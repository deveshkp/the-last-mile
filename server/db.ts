import { eq, and, desc, asc, sql, like, or, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import Papa from "papaparse";
import {
  InsertUser,
  users,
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
} from "../drizzle/schema";
import { ENV } from "./_core/env";

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

// ─── User Queries ────────────────────────────────────────────────────
export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const db = await getDb();
  if (!db) return;

  const values: InsertUser = { openId: user.openId };
  const updateSet: Record<string, unknown> = {};
  const textFields = ["name", "email", "loginMethod"] as const;
  type TextField = (typeof textFields)[number];
  const assignNullable = (field: TextField) => {
    const value = user[field];
    if (value === undefined) return;
    const normalized = value ?? null;
    values[field] = normalized;
    updateSet[field] = normalized;
  };
  textFields.forEach(assignNullable);
  if (user.lastSignedIn !== undefined) {
    values.lastSignedIn = user.lastSignedIn;
    updateSet.lastSignedIn = user.lastSignedIn;
  }
  if (user.role !== undefined) {
    values.role = user.role;
    updateSet.role = user.role;
  } else if (user.openId === ENV.ownerOpenId) {
    values.role = "admin";
    updateSet.role = "admin";
  }
  if (!values.lastSignedIn) values.lastSignedIn = new Date();
  if (Object.keys(updateSet).length === 0) updateSet.lastSignedIn = new Date();

  await db.insert(users).values(values).onDuplicateKeyUpdate({ set: updateSet });
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

// ─── Batch Queries ───────────────────────────────────────────────────
export async function getAllBatches(limit = 50) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(batches).orderBy(desc(batches.createdAt)).limit(limit);
}

export async function getBatchByBatchId(batchId: string) {
  const db = await getDb();
  if (!db) return null;
  const result = await db.select().from(batches).where(eq(batches.batchId, batchId)).limit(1);
  return result[0] || null;
}

// ─── Quality Check Queries ───────────────────────────────────────────
export async function getQualityChecksByBatch(batchId: string) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(qualityChecks)
    .where(eq(qualityChecks.batchId, batchId))
    .orderBy(asc(qualityChecks.rawDataId));
}

export async function getQualityChecksSummary(batchId: string) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      ruleName: qualityChecks.ruleName,
      fieldName: qualityChecks.fieldName,
      status: qualityChecks.status,
      severity: qualityChecks.severity,
      count: sql<number>`COUNT(*)`.as("count"),
    })
    .from(qualityChecks)
    .where(eq(qualityChecks.batchId, batchId))
    .groupBy(
      qualityChecks.ruleName,
      qualityChecks.fieldName,
      qualityChecks.status,
      qualityChecks.severity
    );
}

// ─── Jira Ticket Generation ──────────────────────────────────────────
async function generateJiraTicketForSchemaAdapt(
  adjustment: any,
  userId: number,
  notes?: string
) {
  const db = await getDb();
  if (!db) return;

  // Get batch info
  const batch = await db.select().from(batches).where(eq(batches.batchId, adjustment.batchId)).limit(1);
  if (!batch[0]) return;

  // Get user info
  const user = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const approverName = user[0]?.name || user[0]?.email || `User ${userId}`;

  // Create Jira ticket template
  const jiraTicket = {
    summary: `Schema Adaptation Required: Extra columns detected in ${batch[0].fileName}`,
    description: `
Schema adaptation request for batch ${adjustment.batchId}.

**Vendor:** ${adjustment.vendorId}
**File:** ${batch[0].fileName}
**Approved By:** ${approverName}
**Approval Notes:** ${notes || 'N/A'}

**Extra Columns Detected:**
${Object.entries(adjustment.rescuedCols || {}).map(([col, val]) => `- ${col}: ${val}`).join('\n')}

**Action Required:**
- Review the extra columns and determine if they should be added to the schema
- Update the schema contract if approved
- Notify the vendor of the schema change
    `,
    priority: "Medium",
    type: "Task",
    labels: ["schema-adaptation", "data-quality"],
  };

  // In a real implementation, this would call Jira API
  // For now, log it and store in audit log
  console.log("[JIRA] Generated ticket:", jiraTicket);

  await db.insert(auditLogs).values({
    eventType: "JIRA_TICKET_CREATED",
    entityType: "ADJUSTMENT",
    entityId: String(adjustment.id),
    batchId: adjustment.batchId,
    vendorId: adjustment.vendorId,
    actionBy: String(userId),
    actionSource: "USER",
    severity: "INFO",
    details: { jiraTicket },
  });
}

// ─── Export and Send to Vendor ───────────────────────────────────────
async function exportAndSendToVendor(
  adjustment: any,
  userId: number,
  reason: string
) {
  const db = await getDb();
  if (!db) return;

  // Get all raw data for the batch
  const rawRows = await db.select().from(rawData).where(eq(rawData.batchId, adjustment.batchId));

  // Export to CSV format
  const csvData = rawRows.map(row => row.rawJson);
  const csvContent = Papa.unparse(csvData);

  // In a real implementation, this would:
  // 1. Generate a CSV file
  // 2. Send email to vendor with the file attached
  // 3. Log the export

  console.log("[VENDOR EXPORT] Exported dataset for batch:", adjustment.batchId);
  console.log("[VENDOR EXPORT] Reason:", reason);
  console.log("[VENDOR EXPORT] Record count:", rawRows.length);

  await db.insert(auditLogs).values({
    eventType: "DATASET_EXPORTED_TO_VENDOR",
    entityType: "BATCH",
    entityId: adjustment.batchId,
    batchId: adjustment.batchId,
    vendorId: adjustment.vendorId,
    actionBy: String(userId),
    actionSource: "USER",
    severity: "WARNING",
    details: { reason, recordCount: rawRows.length, csvContent: csvContent.substring(0, 1000) + "..." },
  });
}

// ─── Adjustment Queries ──────────────────────────────────────────────
export async function getAdjustmentsByBatch(batchId: string) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(adjustments)
    .where(eq(adjustments.batchId, batchId))
    .orderBy(desc(adjustments.createdAt));
}

export async function getPendingAdjustments(batchId?: string) {
  const db = await getDb();
  if (!db) return [];
  const conditions = [eq(adjustments.status, "PENDING")];
  if (batchId) conditions.push(eq(adjustments.batchId, batchId));
  return db
    .select()
    .from(adjustments)
    .where(and(...conditions))
    .orderBy(desc(adjustments.createdAt));
}

export async function approveAdjustmentById(
  adjustmentId: number,
  userId: number,
  notes?: string
) {
  const db = await getDb();
  if (!db) return null;

  await db
    .update(adjustments)
    .set({
      status: "MANUALLY_APPROVED",
      approvedBy: userId,
      approvalNotes: notes || "Approved by user",
      approvedAt: new Date(),
    })
    .where(eq(adjustments.id, adjustmentId));

  const [adj] = await db.select().from(adjustments).where(eq(adjustments.id, adjustmentId));
  if (!adj) return null;

  // Special handling for SCHEMA_ADAPT adjustments
  if (adj.adjustmentType === "SCHEMA_ADAPT") {
    // Generate Jira ticket for schema change approval
    await generateJiraTicketForSchemaAdapt(adj, userId, notes);
  }

  // Check if we already logged this approval to avoid duplicates
  const existingLog = await db
    .select()
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.eventType, "ADJUSTMENT_APPROVED"),
        eq(auditLogs.entityId, String(adjustmentId))
      )
    )
    .limit(1);

  // Only create audit log if one doesn't exist
  if (existingLog.length === 0) {
    // Log approval
    await db.insert(auditLogs).values({
      eventType: "ADJUSTMENT_APPROVED",
      entityType: "ADJUSTMENT",
      entityId: String(adjustmentId),
      batchId: adj.batchId,
      vendorId: adj.vendorId,
      fieldName: adj.fieldName,
      oldValue: adj.originalValue,
      newValue: adj.correctedValue,
      actionBy: String(userId),
      actionSource: "USER",
      severity: "INFO",
      details: { notes },
    });
  }

  // Check if all adjustments for this raw_data_id are resolved
  await checkAndRouteRecord(adj.rawDataId, adj.batchId, adj.vendorId);

  return adj;
}

export async function rejectAdjustmentById(
  adjustmentId: number,
  userId: number,
  reason: string
) {
  const db = await getDb();
  if (!db) return null;

  await db
    .update(adjustments)
    .set({
      status: "REJECTED",
      approvedBy: userId,
      approvalNotes: reason,
      approvedAt: new Date(),
    })
    .where(eq(adjustments.id, adjustmentId));

  const [adj] = await db.select().from(adjustments).where(eq(adjustments.id, adjustmentId));
  if (!adj) return null;

  // Special handling for SCHEMA_ADAPT adjustments
  if (adj.adjustmentType === "SCHEMA_ADAPT") {
    // Export dataset and send to vendor
    await exportAndSendToVendor(adj, userId, reason);
  }

  // Log rejection
  await db.insert(auditLogs).values({
    eventType: "ADJUSTMENT_REJECTED",
    entityType: "ADJUSTMENT",
    entityId: String(adjustmentId),
    batchId: adj.batchId,
    vendorId: adj.vendorId,
    fieldName: adj.fieldName,
    oldValue: adj.originalValue,
    actionBy: String(userId),
    actionSource: "USER",
    severity: "WARNING",
    details: { reason },
  });

  // Any rejection → send record to error log
  const rawRow = await db.select().from(rawData).where(eq(rawData.id, adj.rawDataId)).limit(1);
  if (rawRow[0]) {
    await db.insert(errorLog).values({
      rawDataId: adj.rawDataId,
      batchId: adj.batchId,
      vendorId: adj.vendorId,
      rawJson: rawRow[0].rawJson,
      rejectionReason: reason,
      rejectedBy: userId,
      errorStatus: "OPEN",
    });

    await db.update(rawData).set({ status: "FAILED" }).where(eq(rawData.id, adj.rawDataId));
  }

  return adj;
}

export async function batchApproveAdjustments(
  adjustmentIds: number[],
  userId: number,
  notes?: string
) {
  const db = await getDb();
  if (!db) return;

  for (const id of adjustmentIds) {
    await approveAdjustmentById(id, userId, notes);
  }
}

export async function overrideAdjustmentValue(
  adjustmentId: number,
  newValue: string,
  userId: number
) {
  const db = await getDb();
  if (!db) return null;

  await db
    .update(adjustments)
    .set({
      correctedValue: newValue,
      correctionMethod: "MANUAL_OVERRIDE",
      status: "MANUALLY_APPROVED",
      approvedBy: userId,
      approvalNotes: `Manual override to: ${newValue}`,
      approvedAt: new Date(),
    })
    .where(eq(adjustments.id, adjustmentId));

  const [adj] = await db.select().from(adjustments).where(eq(adjustments.id, adjustmentId));
  if (!adj) return null;

  // Check if we already logged this override to avoid duplicates
  const existingLog = await db
    .select()
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.eventType, "MANUAL_OVERRIDE"),
        eq(auditLogs.entityId, String(adjustmentId)),
        eq(auditLogs.fieldName, adj.fieldName || "")
      )
    )
    .limit(1);

  // Only create audit log if one doesn't exist
  if (existingLog.length === 0) {
    await db.insert(auditLogs).values({
      eventType: "MANUAL_OVERRIDE",
      entityType: "ADJUSTMENT",
      entityId: String(adjustmentId),
      batchId: adj.batchId,
      vendorId: adj.vendorId,
      fieldName: adj.fieldName,
      oldValue: adj.originalValue,
      newValue,
      actionBy: String(userId),
      actionSource: "USER",
      severity: "INFO",
    });
  }

  await checkAndRouteRecord(adj.rawDataId, adj.batchId, adj.vendorId);
  return adj;
}

// ─── Record Routing After Adjustment Resolution ──────────────────────
async function checkAndRouteRecord(
  rawDataId: number,
  batchId: string,
  vendorId: string
) {
  console.log(`[checkAndRouteRecord] Starting for rawDataId=${rawDataId}, batchId=${batchId}`);
  const db = await getDb();
  if (!db) {
    console.log(`[checkAndRouteRecord] DB not available`);
    return;
  }

  const allAdj = await db
    .select()
    .from(adjustments)
    .where(eq(adjustments.rawDataId, rawDataId));

  console.log(`[checkAndRouteRecord] Found ${allAdj.length} adjustments:`, allAdj.map(a => ({ id: a.id, field: a.fieldName, status: a.status })));

  const pending = allAdj.filter((a) => a.status === "PENDING");
  const rejected = allAdj.filter((a) => a.status === "REJECTED");

  console.log(`[checkAndRouteRecord] Pending: ${pending.length}, Rejected: ${rejected.length}`);

  if (pending.length > 0) {
    console.log(`[checkAndRouteRecord] Still has pending adjustments, skipping routing`);
    return; // Still waiting
  }

  if (rejected.length > 0) {
    console.log(`[checkAndRouteRecord] Has rejected adjustments, already handled`);
    // Already handled in rejectAdjustmentById
    return;
  }

  // All approved — build corrected record and insert to final_data
  console.log(`[checkAndRouteRecord] All adjustments approved, building corrected record`);
  const rawRow = await db.select().from(rawData).where(eq(rawData.id, rawDataId)).limit(1);
  if (!rawRow[0]) {
    console.log(`[checkAndRouteRecord] Raw data not found for rawDataId=${rawDataId}`);
    return;
  }

  const rawJson = rawRow[0].rawJson as Record<string, string>;
  console.log(`[checkAndRouteRecord] Raw JSON:`, rawJson);

  // Apply corrections
  const corrected = { ...rawJson };
  for (const adj of allAdj) {
    if (
      (adj.status === "MANUALLY_APPROVED" || adj.status === "AUTO_APPROVED") &&
      adj.correctedValue
    ) {
      console.log(`[checkAndRouteRecord] Applying correction: ${adj.fieldName} = ${adj.correctedValue} (was: ${corrected[adj.fieldName]})`);
      corrected[adj.fieldName] = adj.correctedValue;
    }
  }

  console.log(`[checkAndRouteRecord] Corrected record:`, corrected);

  const parseNum = (v: string | null | undefined) => {
    if (!v) return null;
    const cleaned = String(v).replace(/,/g, "");
    const n = Number(cleaned);
    return isNaN(n) ? null : n;
  };

  const toDecimal = (v: string | null | undefined) => {
    const num = parseNum(v);
    return num !== null ? num : null;
  };

  try {
    console.log(`[checkAndRouteRecord] Inserting to final_data...`);
    await db.insert(finalData).values({
      rawDataId,
      batchId,
      vendorId,
      cusip: corrected.CUSIP || corrected.cusip,
      portfolio: corrected.PORTFOLIO || corrected.portfolio,
      invnum: parseNum(corrected.INVNUM || corrected.invnum) as any,
      maturity: corrected.MATURITY || corrected.maturity,
      desc1: corrected.DESC_1 || corrected.desc_1,
      mktValue: toDecimal(corrected.MKT_VALUE || corrected.mkt_value) as any,
      curFace: toDecimal(corrected.CUR_FACE || corrected.cur_face) as any,
      origFace: toDecimal(corrected.ORIG_FACE || corrected.orig_face) as any,
      price: toDecimal(corrected.PRICE || corrected.price) as any,
      wal: toDecimal(corrected.WAL || corrected.wal) as any,
      coupon: toDecimal(corrected.COUPON || corrected.coupon) as any,
      qualityScore: rawRow[0].qualityScore,
      adjustmentsApplied: allAdj.length,
      approvalStatus: "MANUALLY_APPROVED",
    });
    console.log(`[checkAndRouteRecord] Successfully inserted to final_data`);
  } catch (insertError: any) {
    console.error(`[checkAndRouteRecord] Failed to insert to final_data:`, insertError.message);
    console.error(`[checkAndRouteRecord] Stack:`, insertError.stack);
    throw insertError;
  }

  await db.update(rawData).set({ status: "PASSED" }).where(eq(rawData.id, rawDataId));
  console.log(`[checkAndRouteRecord] Updated raw_data status to PASSED`);

  await db.insert(auditLogs).values({
    eventType: "RECORD_TO_FINAL",
    entityType: "RECORD",
    entityId: String(rawDataId),
    batchId,
    vendorId,
    actionBy: "SYSTEM",
    actionSource: "SYSTEM",
    severity: "INFO",
    details: { adjustmentsApplied: allAdj.length },
  });
  console.log(`[checkAndRouteRecord] Created RECORD_TO_FINAL audit log`);

  // Update batch counts
  await updateBatchCounts(batchId);
  console.log(`[checkAndRouteRecord] Updated batch counts, routing complete`);
}

async function updateBatchCounts(batchId: string) {
  const db = await getDb();
  if (!db) return;

  const passed = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(rawData)
    .where(and(eq(rawData.batchId, batchId), eq(rawData.status, "PASSED")));

  const failed = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(rawData)
    .where(and(eq(rawData.batchId, batchId), eq(rawData.status, "FAILED")));

  const pending = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(rawData)
    .where(
      and(
        eq(rawData.batchId, batchId),
        or(eq(rawData.status, "ADJUSTED"), eq(rawData.status, "PROCESSING"))
      )
    );

  const p = Number(passed[0]?.count || 0);
  const f = Number(failed[0]?.count || 0);
  const pe = Number(pending[0]?.count || 0);

  await db
    .update(batches)
    .set({
      recordsPassed: p,
      recordsFailed: f,
      recordsPending: pe,
      status: pe > 0 ? "PARTIAL" : "COMPLETED",
      completedAt: pe === 0 ? new Date() : undefined,
    })
    .where(eq(batches.batchId, batchId));
}

// ─── Record-wise Adjustment Queries ─────────────────────────────────
export async function getRecordAdjustmentsByBatch(batchId: string) {
  const db = await getDb();
  if (!db) return [];

  // Get all raw_data records that have adjustments for this batch
  const adjRows = await db
    .select()
    .from(adjustments)
    .where(eq(adjustments.batchId, batchId))
    .orderBy(asc(adjustments.rawDataId), asc(adjustments.createdAt));

  if (adjRows.length === 0) return [];

  // Get unique rawDataIds
  const rawDataIds = Array.from(new Set(adjRows.map((a) => a.rawDataId)));

  // Fetch raw_data rows for context
  const rawRows = await db
    .select()
    .from(rawData)
    .where(inArray(rawData.id, rawDataIds));

  const rawMap = new Map(rawRows.map((r) => [r.id, r]));

  // Group adjustments by rawDataId
  const grouped: Array<{
    rawDataId: number;
    rowNumber: number;
    status: string;
    qualityScore: string | null;
    rawJson: Record<string, any>;
    adjustments: typeof adjRows;
  }> = [];

  const adjByRaw = new Map<number, typeof adjRows>();
  for (const adj of adjRows) {
    if (!adjByRaw.has(adj.rawDataId)) adjByRaw.set(adj.rawDataId, []);
    adjByRaw.get(adj.rawDataId)!.push(adj);
  }

  for (const [rawId, adjs] of Array.from(adjByRaw)) {
    const raw = rawMap.get(rawId);
    grouped.push({
      rawDataId: rawId,
      rowNumber: raw?.rowNumber ?? 0,
      status: raw?.status ?? "UNKNOWN",
      qualityScore: raw?.qualityScore ?? null,
      rawJson: (raw?.rawJson as Record<string, any>) ?? {},
      adjustments: adjs,
    });
  }

  // Sort by row number
  grouped.sort((a, b) => a.rowNumber - b.rowNumber);

  return grouped;
}

// ─── Enhanced Audit Logs with Row Data ──────────────────────────────
export async function getAuditLogsEnhanced(filters?: {
  batchId?: string;
  vendorId?: string;
  eventType?: string;
  limit?: number;
}) {
  const db = await getDb();
  if (!db) return [];

  const conditions = [];
  if (filters?.batchId) conditions.push(eq(auditLogs.batchId, filters.batchId));
  if (filters?.vendorId) conditions.push(eq(auditLogs.vendorId, filters.vendorId));
  if (filters?.eventType) conditions.push(eq(auditLogs.eventType, filters.eventType));

  let logs;
  if (conditions.length > 0) {
    logs = await db
      .select()
      .from(auditLogs)
      .where(and(...conditions))
      .orderBy(desc(auditLogs.createdAt))
      .limit(filters?.limit || 200);
  } else {
    logs = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(filters?.limit || 200);
  }

  // Enrich with raw_data row info where entityType is RECORD or ADJUSTMENT
  const entityIds = logs
    .filter((l) => l.entityId && (l.entityType === "RECORD" || l.entityType === "ADJUSTMENT"))
    .map((l) => Number(l.entityId))
    .filter((id) => !isNaN(id) && id > 0);

  let rawMap = new Map<number, { rowNumber: number; rawJson: any }>(); 
  if (entityIds.length > 0) {
    // For ADJUSTMENT logs, entityId is the adjustment id, we need to get rawDataId
    const adjEntityIds = logs
      .filter((l) => l.entityType === "ADJUSTMENT" && l.entityId)
      .map((l) => Number(l.entityId))
      .filter((id) => !isNaN(id) && id > 0);

    let adjRawMap = new Map<number, number>(); // adjustmentId -> rawDataId
    if (adjEntityIds.length > 0) {
      const adjRows = await db
        .select({ id: adjustments.id, rawDataId: adjustments.rawDataId })
        .from(adjustments)
        .where(inArray(adjustments.id, adjEntityIds));
      for (const a of adjRows) {
        adjRawMap.set(a.id, a.rawDataId);
      }
    }

    // Collect all rawDataIds we need
    const allRawIds = new Set<number>();
    for (const l of logs) {
      if (l.entityType === "RECORD" && l.entityId) {
        const id = Number(l.entityId);
        if (!isNaN(id) && id > 0) allRawIds.add(id);
      }
      if (l.entityType === "ADJUSTMENT" && l.entityId) {
        const rawId = adjRawMap.get(Number(l.entityId));
        if (rawId) allRawIds.add(rawId);
      }
    }

    if (allRawIds.size > 0) {
      const rawRows = await db
        .select({ id: rawData.id, rowNumber: rawData.rowNumber, rawJson: rawData.rawJson })
        .from(rawData)
        .where(inArray(rawData.id, Array.from(allRawIds)));
      for (const r of rawRows) {
        rawMap.set(r.id, { rowNumber: r.rowNumber, rawJson: r.rawJson });
      }
    }

    // Enrich logs
    return logs.map((l) => {
      let rowNumber: number | null = null;
      let rowData: any = null;

      if (l.entityType === "RECORD" && l.entityId) {
        const raw = rawMap.get(Number(l.entityId));
        if (raw) {
          rowNumber = raw.rowNumber;
          rowData = raw.rawJson;
        }
      } else if (l.entityType === "ADJUSTMENT" && l.entityId) {
        const rawId = adjRawMap.get(Number(l.entityId));
        if (rawId) {
          const raw = rawMap.get(rawId);
          if (raw) {
            rowNumber = raw.rowNumber;
            rowData = raw.rawJson;
          }
        }
      }

      return { ...l, rowNumber, rowData };
    });
  }

  return logs.map((l) => ({ ...l, rowNumber: null as number | null, rowData: null as any }));
}

// ─── Final Data Queries ──────────────────────────────────────────────
export async function getFinalDataByBatch(batchId: string) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(finalData).where(eq(finalData.batchId, batchId));
}

export async function getAllFinalData(limit = 100) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(finalData).orderBy(desc(finalData.createdAt)).limit(limit);
}

// ─── Error Log Queries ───────────────────────────────────────────────
export async function getErrorLogByBatch(batchId: string) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(errorLog).where(eq(errorLog.batchId, batchId));
}

export async function getAllErrors(limit = 100) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(errorLog).orderBy(desc(errorLog.createdAt)).limit(limit);
}

// ─── Audit Log Queries ──────────────────────────────────────────────
export async function getAuditLogs(filters?: {
  batchId?: string;
  vendorId?: string;
  eventType?: string;
  limit?: number;
}) {
  const db = await getDb();
  if (!db) return [];

  const conditions = [];
  if (filters?.batchId) conditions.push(eq(auditLogs.batchId, filters.batchId));
  if (filters?.vendorId) conditions.push(eq(auditLogs.vendorId, filters.vendorId));
  if (filters?.eventType) conditions.push(eq(auditLogs.eventType, filters.eventType));

  const query = db.select().from(auditLogs);
  if (conditions.length > 0) {
    return query
      .where(and(...conditions))
      .orderBy(desc(auditLogs.createdAt))
      .limit(filters?.limit || 200);
  }
  return query.orderBy(desc(auditLogs.createdAt)).limit(filters?.limit || 200);
}

// ─── Schema Version Queries ─────────────────────────────────────────
export async function getSchemaVersions(vendorId?: string) {
  const db = await getDb();
  if (!db) return [];
  if (vendorId) {
    return db
      .select()
      .from(schemaVersions)
      .where(eq(schemaVersions.vendorId, vendorId))
      .orderBy(desc(schemaVersions.version));
  }
  return db.select().from(schemaVersions).orderBy(desc(schemaVersions.version));
}

export async function getActiveSchemaVersion(vendorId: string) {
  const db = await getDb();
  if (!db) return null;
  const result = await db
    .select()
    .from(schemaVersions)
    .where(and(eq(schemaVersions.vendorId, vendorId), eq(schemaVersions.status, "ACTIVE")))
    .limit(1);
  return result[0] || null;
}

export async function createSchemaVersion(
  vendorId: string,
  yamlContent: string,
  fieldsJson: any,
  qualityRulesJson: any,
  changeReason: string
) {
  const db = await getDb();
  if (!db) return null;

  // Get next version number
  const existing = await db
    .select({ version: schemaVersions.version })
    .from(schemaVersions)
    .where(eq(schemaVersions.vendorId, vendorId))
    .orderBy(desc(schemaVersions.version))
    .limit(1);

  const nextVersion = (existing[0]?.version || 0) + 1;

  // Deprecate current active
  await db
    .update(schemaVersions)
    .set({ status: "DEPRECATED" })
    .where(and(eq(schemaVersions.vendorId, vendorId), eq(schemaVersions.status, "ACTIVE")));

  const [result] = await db.insert(schemaVersions).values({
    vendorId,
    version: nextVersion,
    schemaYaml: yamlContent,
    fieldsJson,
    qualityRulesJson,
    status: "ACTIVE",
    changeReason,
    effectiveDate: new Date(),
  });

  return { id: (result as any).insertId, version: nextVersion };
}

// ─── Dashboard Stats ─────────────────────────────────────────────────
export async function getDashboardStats() {
  const db = await getDb();
  if (!db) return null;

  const totalBatches = await db.select({ count: sql<number>`COUNT(*)` }).from(batches);
  const totalRecords = await db.select({ count: sql<number>`COUNT(*)` }).from(rawData);
  const totalFinal = await db.select({ count: sql<number>`COUNT(*)` }).from(finalData);
  const totalErrors = await db.select({ count: sql<number>`COUNT(*)` }).from(errorLog);
  const pendingAdj = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(adjustments)
    .where(eq(adjustments.status, "PENDING"));
  const recentBatches = await db
    .select()
    .from(batches)
    .orderBy(desc(batches.createdAt))
    .limit(10);

  return {
    totalBatches: Number(totalBatches[0]?.count || 0),
    totalRecords: Number(totalRecords[0]?.count || 0),
    totalFinalRecords: Number(totalFinal[0]?.count || 0),
    totalErrors: Number(totalErrors[0]?.count || 0),
    pendingAdjustments: Number(pendingAdj[0]?.count || 0),
    recentBatches,
  };
}

// ─── Vendor Feedback ─────────────────────────────────────────────────
export async function getVendorFeedbackByBatch(batchId: string) {
  const db = await getDb();
  if (!db) return null;

  const result = await db
    .select()
    .from(vendorFeedback)
    .where(eq(vendorFeedback.batchId, batchId))
    .limit(1);

  return result[0] || null;
}

export async function getAllVendorFeedback() {
  const db = await getDb();
  if (!db) return [];

  return await db
    .select()
    .from(vendorFeedback)
    .orderBy(desc(vendorFeedback.createdAt));
}

export async function createVendorFeedback(feedback: {
  batchId: string;
  vendorId: string;
  fileName?: string;
  qualityScore?: string | number;
  totalRecords?: number;
  failedRecords?: number;
  failureSummary?: any;
  aiNarrative?: string;
  resubmissionDeadline?: Date;
}) {
  const db = await getDb();
  if (!db) return null;

  const values = {
    ...feedback,
    qualityScore: feedback.qualityScore ? String(feedback.qualityScore) : undefined,
  };

  const result = await db
    .insert(vendorFeedback)
    .values(values)
    .$returningId();

  return result[0];
}

// ─── Test/Debug Functions ───────────────────────────────────────────
export async function testRouteRecord(rawDataId: number) {
  const db = await getDb();
  if (!db) return { success: false, error: "Database not available" };

  // Get the raw data record
  const rawRow = await db.select().from(rawData).where(eq(rawData.id, rawDataId)).limit(1);
  if (!rawRow[0]) {
    return { success: false, error: `Raw data record ${rawDataId} not found` };
  }

  const batchId = rawRow[0].batchId;
  const vendorId = rawRow[0].vendorId;

  console.log(`[testRouteRecord] Manually triggering routing for rawDataId=${rawDataId}`);

  try {
    await checkAndRouteRecord(rawDataId, batchId, vendorId);
    return { success: true, message: "Routing triggered successfully", rawDataId, batchId };
  } catch (error: any) {
    console.error(`[testRouteRecord] Error:`, error);
    return { success: false, error: error.message, stack: error.stack };
  }
}
