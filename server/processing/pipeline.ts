import { getDb } from "../db";
import {
  batches,
  rawData,
  qualityChecks,
  adjustments,
  finalData,
  errorLog,
  auditLogs,
  schemaVersions,
  columnMappings,
  vendorFeedback,
} from "../../drizzle/schema";
import { eq, and, desc, sql } from "drizzle-orm";
import {
  parseCSV,
  matchColumns,
  parseSchemaContract,
  mapRowToSchema,
  parseNumericValue,
} from "./csv-processor";
import {
  runQualityChecks,
  calculateQualityScore,
  generateAdjustments,
  findDuplicates,
} from "./rule-engine";
import type {
  SchemaContract,
  ColumnMatchResult,
  ProcessingResult,
} from "../../shared/pipeline-types";
import { DEFAULT_SCHEMA_YAML } from "../../shared/pipeline-types";

// ─── Safe Decimal Conversion ────────────────────────────────────────
// Converts a string value to a decimal-safe string for DB insertion.
// Returns null (not "null") when the value is empty or non-numeric.
function safeDecimal(val: string | null | undefined): string | null {
  const num = parseNumericValue(val);
  return num !== null ? String(num) : null;
}

// Safely truncate strings to avoid DB column overflow
function safeTruncate(val: string | null | undefined, maxLen: number): string | null {
  if (val === null || val === undefined) return null;
  return val.length > maxLen ? val.substring(0, maxLen) : val;
}

// ─── Generate Batch ID ───────────────────────────────────────────────
function generateBatchId(): string {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const rand = Math.random().toString(36).substring(2, 6);
  return `batch-${dateStr}-${rand}`;
}

// ─── Get Active Schema Contract ──────────────────────────────────────
export async function getActiveContract(vendorId: string): Promise<{
  contract: SchemaContract;
  versionId: number;
}> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const versions = await db
    .select()
    .from(schemaVersions)
    .where(
      and(eq(schemaVersions.vendorId, vendorId), eq(schemaVersions.status, "ACTIVE"))
    )
    .orderBy(desc(schemaVersions.version))
    .limit(1);

  if (versions.length > 0) {
    return {
      contract: parseSchemaContract(versions[0].schemaYaml),
      versionId: versions[0].id,
    };
  }

  // Seed default contract
  const defaultContract = parseSchemaContract(DEFAULT_SCHEMA_YAML);
  const [inserted] = await db.insert(schemaVersions).values({
    vendorId,
    version: 1,
    schemaYaml: DEFAULT_SCHEMA_YAML,
    fieldsJson: defaultContract.schema.fields,
    qualityRulesJson: defaultContract.qualityRules,
    status: "ACTIVE",
    changeReason: "Initial schema contract",
    effectiveDate: new Date(),
  });

  return {
    contract: defaultContract,
    versionId: (inserted as any).insertId || 1,
  };
}

// ─── Get Prior Day Data ──────────────────────────────────────────────
async function getPriorDayData(
  vendorId: string,
  currentBatchId: string
): Promise<Map<string, Record<string, string | null>>> {
  const db = await getDb();
  if (!db) return new Map();

  // Find the most recent completed batch for this vendor
  const priorBatches = await db
    .select()
    .from(batches)
    .where(
      and(
        eq(batches.vendorId, vendorId),
        eq(batches.status, "COMPLETED")
      )
    )
    .orderBy(desc(batches.createdAt))
    .limit(1);

  if (priorBatches.length === 0) return new Map();

  const priorBatchId = priorBatches[0].batchId;

  // Get final data from prior batch
  const priorRecords = await db
    .select()
    .from(finalData)
    .where(eq(finalData.batchId, priorBatchId));

  const priorMap = new Map<string, Record<string, string | null>>();
  for (const rec of priorRecords) {
    const key = `${rec.cusip}|${rec.portfolio}|${rec.invnum}`;
    priorMap.set(key, {
      CUSIP: rec.cusip,
      PORTFOLIO: rec.portfolio,
      INVNUM: rec.invnum?.toString() ?? null,
      MATURITY: rec.maturity,
      DESC_1: rec.desc1,
      MKT_VALUE: rec.mktValue?.toString() ?? null,
      CUR_FACE: rec.curFace?.toString() ?? null,
      ORIG_FACE: rec.origFace?.toString() ?? null,
      PRICE: rec.price?.toString() ?? null,
      WAL: rec.wal?.toString() ?? null,
      COUPON: rec.coupon?.toString() ?? null,
    });
  }

  return priorMap;
}

// ─── Main Processing Pipeline ────────────────────────────────────────
export async function processCSVUpload(
  csvContent: string,
  fileName: string,
  vendorId: string,
  uploadedBy?: string
): Promise<ProcessingResult> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const batchId = generateBatchId();

  // STEP 1: Parse CSV
  const parsed = parseCSV(csvContent);
  if (parsed.rows.length === 0) {
    throw new Error("CSV file is empty or could not be parsed");
  }

  // STEP 2: Get active schema contract
  const { contract, versionId } = await getActiveContract(vendorId);

  // STEP 3: Match columns
  const columnMatches = matchColumns(parsed.sanitizedHeaders, contract);

  // Create batch record
  await db.insert(batches).values({
    batchId,
    vendorId,
    fileName,
    recordCount: parsed.rows.length,
    status: "PROCESSING",
    schemaVersionId: versionId,
    uploadedBy: uploadedBy || "SYSTEM",
  });

  // Log upload event
  await db.insert(auditLogs).values({
    eventType: "CSV_UPLOADED",
    entityType: "BATCH",
    entityId: batchId,
    batchId,
    vendorId,
    actionBy: uploadedBy || "SYSTEM",
    actionSource: "SYSTEM",
    severity: "INFO",
    details: {
      fileName,
      recordCount: parsed.rows.length,
      detectedColumns: parsed.sanitizedHeaders,
    },
  });

  // Log schema detection
  const schemaChanges = columnMatches.filter(
    (m) => m.method !== "EXACT" && m.method !== "SANITIZATION"
  );
  if (schemaChanges.length > 0) {
    await db.insert(auditLogs).values({
      eventType: "SCHEMA_CHANGE_DETECTED",
      entityType: "SCHEMA",
      entityId: batchId,
      batchId,
      vendorId,
      actionBy: "SYSTEM",
      actionSource: "SYSTEM",
      severity: schemaChanges.some((c) => c.method === "EXTRA") ? "WARNING" : "INFO",
      details: { schemaChanges },
    });
  }
  // Store column mappings
  for (const match of columnMatches) {
    if (match.method !== "EXACT" && match.expectedColumn) {
      await db.insert(columnMappings).values({
        vendorId,
        vendorColumn: match.vendorColumn,
        expectedColumn: match.expectedColumn,
        matchConfidence: String(match.confidence) as any,
        matchMethod: match.method === "EXTRA" ? "MANUAL" : match.method,
        timesSeen: 1,
        isActive: true,
      });
    }
  }

  // STEP 4: Get prior day data for comparison
  const priorDayData = await getPriorDayData(vendorId, batchId);

  // STEP 5: Map rows and run quality checks
  const mappedRows: Record<string, string | null>[] = [];
  const allChecks: { rowIndex: number; checks: any[]; score: number }[] = [];
  const allAdjustments: { rowIndex: number; adjustments: any[] }[] = [];

  // Check for duplicates first
  const tempMapped = parsed.rows.map((row) => mapRowToSchema(row, columnMatches));
  const dupKeyFields = contract.qualityRules
    .find((r) => r.rule === "DUPLICATE_CHECK")?.fields || [];
  const duplicateIndices = findDuplicates(tempMapped, dupKeyFields);

  for (let i = 0; i < parsed.rows.length; i++) {
    const row = parsed.rows[i];
    const mapped = mapRowToSchema(row, columnMatches);
    mappedRows.push(mapped);

    // Get prior day row
    const key = `${mapped.CUSIP}|${mapped.PORTFOLIO}|${mapped.INVNUM}`;
    const priorRow = priorDayData.get(key) || null;

    // Run quality checks
    const checks = runQualityChecks(mapped, contract, priorRow);

    // Add duplicate check
    if (duplicateIndices.has(i)) {
      checks.push({
        ruleName: "DUPLICATE_CHECK",
        fieldName: dupKeyFields.join(", "),
        status: "FAILED" as const,
        severity: "HIGH" as const,
        expectedValue: "unique record",
        actualValue: `duplicate at row ${i + 1}`,
        message: `Duplicate record detected (key: ${dupKeyFields.join(", ")})`,
      });
    }

    // Add quality check failures for extra columns
    const extraColumnsForRow = columnMatches.filter((m) => m.method === "EXTRA");
    for (const extra of extraColumnsForRow) {
      const val = row[extra.vendorColumn];
      if (val !== undefined && val !== "") {
        checks.push({
          ruleName: "SCHEMA_COMPLIANCE",
          fieldName: extra.vendorColumn,
          status: "FAILED" as const,
          severity: "HIGH" as const,
          expectedValue: "column in schema",
          actualValue: val,
          message: `Column "${extra.vendorColumn}" not defined in schema contract (value: "${val}")`,
        });
      }
    }

    const score = calculateQualityScore(checks);
    allChecks.push({ rowIndex: i, checks, score });

    // Insert raw data
    await db.insert(rawData).values({
      batchId,
      vendorId,
      rowNumber: i + 1,
      rawJson: row,
      detectedColumns: parsed.sanitizedHeaders,
      status: "PROCESSING",
      qualityScore: String(score) as any,
    });

    // Get the raw_data id
    const rawRows = await db
      .select({ id: rawData.id })
      .from(rawData)
      .where(and(eq(rawData.batchId, batchId), eq(rawData.rowNumber, i + 1)))
      .limit(1);
    const rawDataId = rawRows[0]?.id || 0;

    // Insert quality checks
    for (const check of checks) {
      await db.insert(qualityChecks).values({
        rawDataId,
        batchId,
        ruleName: check.ruleName,
        fieldName: check.fieldName,
        status: check.status,
        severity: check.severity,
        expectedValue: check.expectedValue,
        actualValue: check.actualValue,
        priorDayValue: check.priorDayValue,
        message: check.message,
      });
    }

    // Generate adjustments for failed checks
    const failedChecks = checks.filter((c) => c.status === "FAILED" || c.status === "WARNING");
    if (failedChecks.length > 0) {
      const adjSuggestions = generateAdjustments(mapped, checks, contract, priorRow);
      allAdjustments.push({ rowIndex: i, adjustments: adjSuggestions });

      for (const adj of adjSuggestions) {
        const autoApprove = adj.confidence >= 90;
        await db.insert(adjustments).values({
          rawDataId,
          batchId,
          vendorId,
          fieldName: adj.fieldName,
          originalValue: adj.originalValue,
          correctedValue: adj.correctedValue,
          adjustmentType: adj.adjustmentType,
          correctionMethod: adj.correctionMethod,
          ruleViolated: adj.ruleViolated,
          confidence: String(adj.confidence) as any,
          severity: adj.severity,
          scope: adj.scope,
          priorDayValue: adj.priorDayValue,
          aiReasoning: adj.aiReasoning,
          patternId: adj.patternId,
          status: autoApprove ? "AUTO_APPROVED" : "PENDING",
          approvedAt: autoApprove ? new Date() : undefined,
        });

        // Log adjustment creation
        await db.insert(auditLogs).values({
          eventType: "ADJUSTMENT_CREATED",
          entityType: "ADJUSTMENT",
          entityId: String(rawDataId),
          batchId,
          vendorId,
          fieldName: adj.fieldName,
          oldValue: adj.originalValue,
          newValue: adj.correctedValue,
          ruleViolated: adj.ruleViolated,
          actionBy: "SYSTEM",
          actionSource: adj.correctionMethod === "RULE_ENGINE" ? "RULE_ENGINE" : "SYSTEM",
          severity: adj.severity === "HIGH" ? "WARNING" : "INFO",
          details: { confidence: adj.confidence, autoApproved: autoApprove },
        });
      }
    }

    // Generate SCHEMA_ADAPT adjustment for extra columns
    const extraColumns = columnMatches.filter((m) => m.method === "EXTRA");
    if (extraColumns.length > 0) {
      const rescuedCols: Record<string, string> = {};
      for (const extra of extraColumns) {
        const val = row[extra.vendorColumn];
        if (val !== undefined && val !== "") {
          rescuedCols[extra.vendorColumn] = val;
        }
      }
      if (Object.keys(rescuedCols).length > 0) {
        await db.insert(adjustments).values({
          rawDataId,
          batchId,
          vendorId,
          fieldName: "SCHEMA_ADAPT",
          originalValue: null,
          correctedValue: null,
          adjustmentType: "SCHEMA_ADAPT",
          correctionMethod: "RULE_ENGINE",
          ruleViolated: "EXTRA_COLUMNS",
          confidence: String(100) as any,
          severity: "MEDIUM",
          scope: "RECORD_LEVEL",
          rescuedCols,
          status: "PENDING",
        });

        // Log schema adaptation
        await db.insert(auditLogs).values({
          eventType: "SCHEMA_ADAPT_CREATED",
          entityType: "ADJUSTMENT",
          entityId: String(rawDataId),
          batchId,
          vendorId,
          fieldName: "SCHEMA_ADAPT",
          actionBy: "SYSTEM",
          actionSource: "SYSTEM",
          severity: "INFO",
          details: { rescuedCols },
        });
      }
    }
  }

  // STEP 6: Calculate batch-level metrics
  const scores = allChecks.map((c) => c.score);
  const avgScore = scores.reduce((a, b) => a + b, 0) / scores.length;
  const passedCount = allChecks.filter((c) => c.score >= 70).length;
  const failedCount = allChecks.filter((c) => c.score < 50).length;
  const pendingCount = allChecks.filter((c) => c.score >= 50 && c.score < 70).length;

  // STEP 7: Route records
  const fileRejectThreshold = contract.qualityThresholds?.fileReject || 50;
  const fileRejected = avgScore < fileRejectThreshold;

  if (fileRejected) {
    // FILE-LEVEL REJECTION
    await db
      .update(batches)
      .set({
        status: "VENDOR_RETURN",
        qualityScoreAvg: String(avgScore) as any,
        recordsPassed: 0,
        recordsFailed: parsed.rows.length,
        recordsPending: 0,
        completedAt: new Date(),
      })
      .where(eq(batches.batchId, batchId));

    // Move all records to error log
    for (let i = 0; i < parsed.rows.length; i++) {
      const rawRows = await db
        .select({ id: rawData.id })
        .from(rawData)
        .where(and(eq(rawData.batchId, batchId), eq(rawData.rowNumber, i + 1)))
        .limit(1);

      await db.insert(errorLog).values({
        rawDataId: rawRows[0]?.id,
        batchId,
        vendorId,
        rawJson: parsed.rows[i],
        rejectionReason: `File-level rejection: quality score ${avgScore.toFixed(1)}% below threshold ${fileRejectThreshold}%`,
        errorStatus: "OPEN",
      });

      await db
        .update(rawData)
        .set({ status: "FAILED" })
        .where(eq(rawData.id, rawRows[0]?.id || 0));
    }

    // Create vendor feedback
    const failureSummary: Record<string, number> = {};
    for (const { checks } of allChecks) {
      for (const check of checks) {
        if (check.status === "FAILED") {
          const key = `${check.ruleName}: ${check.fieldName}`;
          failureSummary[key] = (failureSummary[key] || 0) + 1;
        }
      }
    }

    await db.insert(vendorFeedback).values({
      batchId,
      vendorId,
      fileName,
      qualityScore: String(avgScore) as any,
      totalRecords: parsed.rows.length,
      failedRecords: failedCount + pendingCount,
      failureSummary,
      status: "GENERATED",
      resubmissionDeadline: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    await db.insert(auditLogs).values({
      eventType: "FILE_REJECTED",
      entityType: "BATCH",
      entityId: batchId,
      batchId,
      vendorId,
      actionBy: "SYSTEM",
      actionSource: "SYSTEM",
      severity: "CRITICAL",
      details: { qualityScore: avgScore, threshold: fileRejectThreshold },
    });
  } else {
    // RECORD-LEVEL PROCESSING
    for (let i = 0; i < parsed.rows.length; i++) {
      const { score } = allChecks[i];
      const rawRows = await db
        .select({ id: rawData.id })
        .from(rawData)
        .where(and(eq(rawData.batchId, batchId), eq(rawData.rowNumber, i + 1)))
        .limit(1);
      const rawDataId = rawRows[0]?.id || 0;
      const mapped = mappedRows[i];

      if (score >= 70) {
        // Check for pending adjustments first
        const pendingAdjustments = await db
          .select()
          .from(adjustments)
          .where(
            and(
              eq(adjustments.rawDataId, rawDataId),
              eq(adjustments.status, "PENDING")
            )
          );

        // If there are pending adjustments, skip this record and wait for approval
        if (pendingAdjustments.length > 0) {
          await db
            .update(rawData)
            .set({ status: "ADJUSTED" })
            .where(eq(rawData.id, rawDataId));
          
          // Log that record is waiting for adjustment approval
          await db.insert(auditLogs).values({
            eventType: "RECORD_PENDING_ADJUSTMENT",
            entityType: "RECORD",
            entityId: String(rawDataId),
            batchId,
            vendorId,
            rowNumber: i + 1,
            rowData: mapped,
            actionBy: "SYSTEM",
            actionSource: "SYSTEM",
            severity: "INFO",
            details: { 
              qualityScore: score, 
              pendingAdjustments: pendingAdjustments.length,
              reason: "Waiting for adjustment approval"
            },
          });
          continue; // Skip to next record
        }

        // Apply approved adjustments to the record
        const approvedAdjustments = await db
          .select()
          .from(adjustments)
          .where(
            and(
              eq(adjustments.rawDataId, rawDataId),
              eq(adjustments.status, "AUTO_APPROVED")
            )
          );

        // Create a corrected record by applying adjustments
        const correctedRecord = { ...mapped };
        for (const adj of approvedAdjustments) {
          if (adj.fieldName && adj.correctedValue !== null) {
            const oldValue = correctedRecord[adj.fieldName];
            correctedRecord[adj.fieldName] = adj.correctedValue;
            
            // Log the correction in audit trail
            await db.insert(auditLogs).values({
              eventType: "ADJUSTMENT_APPLIED",
              entityType: "RECORD",
              entityId: String(rawDataId),
              batchId,
              vendorId,
              rowNumber: i + 1,
              fieldName: adj.fieldName,
              oldValue: oldValue || null,
              newValue: adj.correctedValue,
              ruleViolated: adj.ruleViolated || undefined,
              rowData: correctedRecord,
              actionBy: "SYSTEM",
              actionSource: "RULE_ENGINE",
              severity: "INFO",
              details: { 
                adjustmentId: adj.id, 
                confidence: adj.confidence,
                correctionMethod: adj.correctionMethod 
              },
            });
          }
        }

        // Insert corrected record to final_data
        try {
          const invnumParsed = correctedRecord.INVNUM ? parseInt(correctedRecord.INVNUM) : null;
          await db.insert(finalData).values({
            rawDataId,
            batchId,
            vendorId,
            cusip: safeTruncate(correctedRecord.CUSIP, 20),
            portfolio: safeTruncate(correctedRecord.PORTFOLIO, 50),
            invnum: (invnumParsed !== null && !isNaN(invnumParsed)) ? invnumParsed : null,
            maturity: safeTruncate(correctedRecord.MATURITY, 20),
            desc1: safeTruncate(correctedRecord.DESC_1, 255),
            mktValue: safeDecimal(correctedRecord.MKT_VALUE) as any,
            curFace: safeDecimal(correctedRecord.CUR_FACE) as any,
            origFace: safeDecimal(correctedRecord.ORIG_FACE) as any,
            price: safeDecimal(correctedRecord.PRICE) as any,
            wal: safeDecimal(correctedRecord.WAL) as any,
            coupon: safeDecimal(correctedRecord.COUPON) as any,
            qualityScore: String(score) as any,
            adjustmentsApplied: approvedAdjustments.length,
            approvalStatus: approvedAdjustments.length > 0 ? "AUTO_APPROVED" : "DIRECT_PASS",
          });
        } catch (insertErr: any) {
          console.error(`[Pipeline] Failed to insert final_data for row ${i + 1}:`, insertErr.message);
          // Move to error log instead of crashing
          await db.insert(errorLog).values({
            rawDataId,
            batchId,
            vendorId,
            rawJson: parsed.rows[i],
            rejectionReason: `Insert error: ${insertErr.message?.substring(0, 500)}`,
            errorStatus: "OPEN",
          });
          // Adjust counts
          allChecks[i].score = 0; // Mark as failed
          await db.update(rawData).set({ status: "FAILED" }).where(eq(rawData.id, rawDataId));
          continue;
        }

        await db
          .update(rawData)
          .set({ status: "PASSED" })
          .where(eq(rawData.id, rawDataId));

        await db.insert(auditLogs).values({
          eventType: "RECORD_TO_FINAL",
          entityType: "RECORD",
          entityId: String(rawDataId),
          batchId,
          vendorId,
          rowNumber: i + 1,
          rowData: mapped,
          actionBy: "SYSTEM",
          actionSource: "SYSTEM",
          severity: "INFO",
          details: { qualityScore: score, method: "DIRECT_PASS" },
        });
      } else if (score < 50) {
        // Failed — to error log
        await db.insert(errorLog).values({
          rawDataId,
          batchId,
          vendorId,
          rawJson: parsed.rows[i],
          rejectionReason: `Record quality score ${score.toFixed(1)}% below threshold`,
          errorStatus: "OPEN",
        });

        await db
          .update(rawData)
          .set({ status: "FAILED" })
          .where(eq(rawData.id, rawDataId));

        // Add audit log for failed record
        await db.insert(auditLogs).values({
          eventType: "RECORD_REJECTED",
          entityType: "RECORD",
          entityId: String(rawDataId),
          batchId,
          vendorId,
          rowNumber: i + 1,
          rowData: mapped,
          actionBy: "SYSTEM",
          actionSource: "SYSTEM",
          severity: "ERROR",
          details: { qualityScore: score, reason: "Below threshold" },
        });
      } else {
        // Pending — needs adjustment review
        await db
          .update(rawData)
          .set({ status: "ADJUSTED" })
          .where(eq(rawData.id, rawDataId));
      }
    }

    const actualPassed = allChecks.filter((c) => c.score >= 70).length;
    const actualFailed = allChecks.filter((c) => c.score < 50).length;
    const actualPending = allChecks.filter((c) => c.score >= 50 && c.score < 70).length;

    const batchStatus = actualPending > 0 ? "PARTIAL" : "COMPLETED";

    await db
      .update(batches)
      .set({
        status: batchStatus,
        qualityScoreAvg: String(avgScore) as any,
        recordsPassed: actualPassed,
        recordsFailed: actualFailed,
        recordsPending: actualPending,
        completedAt: batchStatus === "COMPLETED" ? new Date() : undefined,
      })
      .where(eq(batches.batchId, batchId));
  }

  return {
    batchId,
    totalRecords: parsed.rows.length,
    passed: fileRejected ? 0 : allChecks.filter((c) => c.score >= 70).length,
    failed: fileRejected ? parsed.rows.length : allChecks.filter((c) => c.score < 50).length,
    pending: fileRejected ? 0 : allChecks.filter((c) => c.score >= 50 && c.score < 70).length,
    qualityScoreAvg: avgScore,
    schemaChanges: columnMatches,
    fileRejected,
  };
}
