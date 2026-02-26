import type {
  SchemaContract,
  SchemaField,
  QualityCheckResult,
  AdjustmentSuggestion,
} from "../../shared/pipeline-types";
import { parseNumericValue } from "./csv-processor";

// ─── Quality Score Calculation ───────────────────────────────────────
export function calculateQualityScore(checks: QualityCheckResult[]): number {
  let score = 100;
  for (const check of checks) {
    if (check.status === "FAILED") {
      if (check.severity === "HIGH") score -= 20;
      else if (check.severity === "MEDIUM") score -= 10;
      else score -= 5;
    } else if (check.status === "WARNING") {
      score -= 2;
    }
  }
  return Math.max(0, score);
}

// ─── Rule Engine ─────────────────────────────────────────────────────
export function runQualityChecks(
  mappedRow: Record<string, string | null>,
  contract: SchemaContract,
  priorDayRow?: Record<string, string | null> | null
): QualityCheckResult[] {
  const results: QualityCheckResult[] = [];
  const fields = contract.schema.fields;
  const rules = contract.qualityRules;

  for (const rule of rules) {
    switch (rule.rule) {
      case "NOT_NULL":
        for (const fieldName of rule.fields) {
          const val = mappedRow[fieldName];
          const passed = val !== null && val !== undefined && val.toString().trim() !== "";
          results.push({
            ruleName: "NOT_NULL",
            fieldName,
            status: passed ? "PASSED" : "FAILED",
            severity: rule.severity,
            expectedValue: "non-null value",
            actualValue: val ?? "NULL",
            message: passed
              ? `${fieldName} has a value`
              : `${fieldName} is null or empty (required field)`,
          });
        }
        break;

      case "TYPE_CHECK":
        for (const fieldName of rule.fields) {
          const val = mappedRow[fieldName];
          if (val === null || val === undefined || val.toString().trim() === "") continue;
          const field = fields.find((f) => f.name === fieldName);
          if (!field) continue;
          const typeOk = checkType(val, field.type);
          results.push({
            ruleName: "TYPE_CHECK",
            fieldName,
            status: typeOk ? "PASSED" : "FAILED",
            severity: rule.severity,
            expectedValue: field.type,
            actualValue: val,
            message: typeOk
              ? `${fieldName} matches expected type ${field.type}`
              : `${fieldName} value "${val}" does not match expected type ${field.type}`,
          });
        }
        break;

      case "RANGE_CHECK":
        for (const fieldName of rule.fields) {
          const val = mappedRow[fieldName];
          if (val === null || val === undefined || val.toString().trim() === "") continue;
          const field = fields.find((f) => f.name === fieldName);
          if (!field) continue;
          const num = parseNumericValue(val);
          if (num === null) continue;
          const inRange =
            (field.min === undefined || num >= field.min) &&
            (field.max === undefined || num <= field.max);
          results.push({
            ruleName: "RANGE_CHECK",
            fieldName,
            status: inRange ? "PASSED" : "FAILED",
            severity: rule.severity,
            expectedValue: `${field.min ?? "-∞"} to ${field.max ?? "∞"}`,
            actualValue: String(num),
            message: inRange
              ? `${fieldName} value ${num} is within range`
              : `${fieldName} value ${num} is outside range [${field.min}, ${field.max}]`,
          });
        }
        break;

      case "DAY_OVER_DAY":
        if (!priorDayRow) break;
        for (const fieldName of rule.fields) {
          const currentVal = parseNumericValue(mappedRow[fieldName]);
          const priorVal = parseNumericValue(priorDayRow[fieldName]);
          if (currentVal === null || priorVal === null || priorVal === 0) continue;
          const pctChange = Math.abs((currentVal - priorVal) / priorVal) * 100;
          const threshold = rule.thresholdPercent || 50;
          const passed = pctChange <= threshold;
          results.push({
            ruleName: "DAY_OVER_DAY",
            fieldName,
            status: passed ? "PASSED" : "WARNING",
            severity: rule.severity,
            expectedValue: `≤${threshold}% change`,
            actualValue: `${pctChange.toFixed(1)}% change`,
            priorDayValue: String(priorVal),
            message: passed
              ? `${fieldName} changed ${pctChange.toFixed(1)}% (within threshold)`
              : `${fieldName} changed ${pctChange.toFixed(1)}% (exceeds ${threshold}% threshold)`,
          });
        }
        break;

      case "EXPECTED_MOVEMENT":
        if (!priorDayRow) break;
        for (const fieldName of rule.fields) {
          const currentVal = mappedRow[fieldName];
          const priorVal = priorDayRow[fieldName];
          if (currentVal === null || priorVal === null) continue;
          const unchanged = currentVal === priorVal;
          results.push({
            ruleName: "EXPECTED_MOVEMENT",
            fieldName,
            status: unchanged ? "WARNING" : "PASSED",
            severity: rule.severity,
            expectedValue: "value should change",
            actualValue: currentVal,
            priorDayValue: priorVal,
            message: unchanged
              ? `${fieldName} unchanged from prior day (expected movement)`
              : `${fieldName} changed from prior day`,
          });
        }
        break;

      case "FORMAT_CHECK":
        for (const fieldName of rule.fields) {
          const val = mappedRow[fieldName];
          if (val === null || val === undefined || val.toString().trim() === "") continue;
          const field = fields.find((f) => f.name === fieldName);
          if (!field || field.type !== "date") continue;
          const formatOk = isValidDateFormat(val, field.format || "MM/DD/YYYY", field.alternateFormats || []);
          results.push({
            ruleName: "FORMAT_CHECK",
            fieldName,
            status: formatOk ? "PASSED" : "WARNING",
            severity: rule.severity,
            expectedValue: field.format || "MM/DD/YYYY",
            actualValue: val,
            message: formatOk
              ? `${fieldName} format is valid`
              : `${fieldName} value "${val}" may not match expected format ${field.format}`,
          });
        }
        break;

      case "DUPLICATE_CHECK":
        // Handled at batch level, not per-record
        break;
    }
  }

  return results;
}

// ─── Generate Adjustment Suggestions ─────────────────────────────────
export function generateAdjustments(
  mappedRow: Record<string, string | null>,
  checks: QualityCheckResult[],
  contract: SchemaContract,
  priorDayRow?: Record<string, string | null> | null
): AdjustmentSuggestion[] {
  const suggestions: AdjustmentSuggestion[] = [];
  const failedChecks = checks.filter((c) => c.status === "FAILED" || c.status === "WARNING");

  for (const check of failedChecks) {
    if (check.status === "PASSED") continue;

    switch (check.ruleName) {
      case "NOT_NULL": {
        // Context-based null fix
        const priorVal = priorDayRow?.[check.fieldName];
        let correctedValue: string | null = null;
        let confidence = 30;

        if (priorVal !== null && priorVal !== undefined) {
          correctedValue = priorVal;
          confidence = 85;
        }

        suggestions.push({
          fieldName: check.fieldName,
          originalValue: null,
          correctedValue,
          adjustmentType: "NULL_FIX",
          correctionMethod: "RULE_ENGINE",
          ruleViolated: "NOT_NULL",
          confidence,
          severity: check.severity,
          scope: "FIELD_LEVEL",
          priorDayValue: priorVal ?? undefined,
        });
        break;
      }

      case "TYPE_CHECK": {
        const val = mappedRow[check.fieldName];
        const field = contract.schema.fields.find((f) => f.name === check.fieldName);
        if (!field || !val) break;

        let correctedValue: string | null = null;
        let confidence = 50;

        if (field.type === "integer" || field.type === "float" || field.type === "decimal") {
          const cleaned = val.replace(/[,\s$%]/g, "");
          const num = Number(cleaned);
          if (!isNaN(num)) {
            correctedValue = String(num);
            confidence = 95;
          }
        }

        suggestions.push({
          fieldName: check.fieldName,
          originalValue: val,
          correctedValue,
          adjustmentType: "TYPE_CONVERT",
          correctionMethod: "RULE_ENGINE",
          ruleViolated: "TYPE_CHECK",
          confidence,
          severity: check.severity,
          scope: "FIELD_LEVEL",
        });
        break;
      }

      case "RANGE_CHECK": {
        suggestions.push({
          fieldName: check.fieldName,
          originalValue: check.actualValue ?? null,
          correctedValue: null,
          adjustmentType: "RANGE_FIX",
          correctionMethod: "RULE_ENGINE",
          ruleViolated: "RANGE_CHECK",
          confidence: 40,
          severity: check.severity,
          scope: "FIELD_LEVEL",
        });
        break;
      }

      case "FORMAT_CHECK": {
        const val = mappedRow[check.fieldName];
        if (!val) break;
        // Try to parse and reformat the date
        const parsed = tryParseDate(val);
        suggestions.push({
          fieldName: check.fieldName,
          originalValue: val,
          correctedValue: parsed,
          adjustmentType: "FORMAT_FIX",
          correctionMethod: "RULE_ENGINE",
          ruleViolated: "FORMAT_CHECK",
          confidence: parsed ? 95 : 40,
          severity: check.severity,
          scope: "FIELD_LEVEL",
        });
        break;
      }

      case "DAY_OVER_DAY":
      case "EXPECTED_MOVEMENT": {
        // These are warnings, flag for review
        if (check.status === "WARNING") {
          suggestions.push({
            fieldName: check.fieldName,
            originalValue: check.actualValue ?? null,
            correctedValue: null,
            adjustmentType: "RANGE_FIX",
            correctionMethod: "RULE_ENGINE",
            ruleViolated: check.ruleName,
            confidence: 60,
            severity: check.severity,
            scope: "FIELD_LEVEL",
            priorDayValue: check.priorDayValue ?? undefined,
          });
        }
        break;
      }
    }
  }

  return suggestions;
}

// ─── Duplicate Detection (batch-level) ───────────────────────────────
export function findDuplicates(
  rows: Record<string, string | null>[],
  keyFields: string[]
): Set<number> {
  const seen = new Map<string, number>();
  const duplicateIndices = new Set<number>();

  for (let i = 0; i < rows.length; i++) {
    const key = keyFields.map((f) => rows[i][f] ?? "").join("|");
    if (seen.has(key)) {
      duplicateIndices.add(i);
      duplicateIndices.add(seen.get(key)!);
    } else {
      seen.set(key, i);
    }
  }

  return duplicateIndices;
}

// ─── Helper Functions ────────────────────────────────────────────────
function checkType(value: string, expectedType: string): boolean {
  const cleaned = value.replace(/,/g, "").trim();
  switch (expectedType) {
    case "integer":
      return /^-?\d+$/.test(cleaned);
    case "float":
    case "decimal":
      return /^-?[\d,]+\.?\d*$/.test(cleaned);
    case "date":
      return !isNaN(Date.parse(value));
    case "string":
      return true;
    case "enum":
      return true;
    default:
      return true;
  }
}

function isValidDateFormat(
  value: string,
  primaryFormat: string,
  alternateFormats: string[]
): boolean {
  // Simple date validation - check if parseable
  const d = new Date(value);
  if (!isNaN(d.getTime())) return true;

  // Try MM/DD/YYYY pattern
  const mmddyyyy = /^\d{1,2}\/\d{1,2}\/\d{4}$/;
  if (mmddyyyy.test(value)) return true;

  return false;
}

function tryParseDate(value: string): string | null {
  const d = new Date(value);
  if (!isNaN(d.getTime())) {
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const yyyy = d.getFullYear();
    return `${mm}/${dd}/${yyyy}`;
  }
  return null;
}
