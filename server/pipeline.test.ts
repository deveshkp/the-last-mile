import { describe, expect, it } from "vitest";
import {
  sanitizeHeader,
  sanitizeHeaders,
  parseCSV,
  parseNumericValue,
  matchColumns,
  parseSchemaContract,
  mapRowToSchema,
} from "./processing/csv-processor";
import {
  runQualityChecks,
  calculateQualityScore,
  generateAdjustments,
  findDuplicates,
} from "./processing/rule-engine";
import { DEFAULT_SCHEMA_YAML } from "../shared/pipeline-types";
import type { SchemaContract, ColumnMatchResult } from "../shared/pipeline-types";

// ─── CSV Processor Tests ────────────────────────────────────────────

describe("sanitizeHeader", () => {
  it("strips BOM character (U+FEFF)", () => {
    expect(sanitizeHeader("\uFEFFCUSIP")).toBe("CUSIP");
  });

  it("strips leading semicolons (15th_Data bad header)", () => {
    expect(sanitizeHeader(";;;;;CUSIP")).toBe("CUSIP");
  });

  it("strips mixed BOM and semicolons", () => {
    expect(sanitizeHeader("\uFEFF;;;CUSIP")).toBe("CUSIP");
  });

  it("trims whitespace", () => {
    expect(sanitizeHeader("  PORTFOLIO  ")).toBe("PORTFOLIO");
  });

  it("strips special chars like # @ $", () => {
    expect(sanitizeHeader("MKT_VALUE$")).toBe("MKT_VALUE");
  });

  it("handles clean headers unchanged", () => {
    expect(sanitizeHeader("PRICE")).toBe("PRICE");
  });
});

describe("sanitizeHeaders", () => {
  it("sanitizes an array of headers", () => {
    const headers = ["\uFEFFCUSIP", ";PORTFOLIO", "PRICE"];
    const result = sanitizeHeaders(headers);
    expect(result).toEqual(["CUSIP", "PORTFOLIO", "PRICE"]);
  });
});

describe("parseCSV", () => {
  it("parses a simple CSV with clean headers", () => {
    const csv = "CUSIP,PORTFOLIO,PRICE\nABC123,PORT1,99.5\nDEF456,PORT2,100.1";
    const result = parseCSV(csv);
    expect(result.sanitizedHeaders).toEqual(["CUSIP", "PORTFOLIO", "PRICE"]);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]["CUSIP"]).toBe("ABC123");
    expect(result.rows[0]["PRICE"]).toBe("99.5");
  });

  it("handles BOM in CSV content", () => {
    const csv = "\uFEFFCUSIP,PORTFOLIO\nABC,PORT1";
    const result = parseCSV(csv);
    expect(result.sanitizedHeaders).toContain("CUSIP");
    expect(result.rows[0]["CUSIP"]).toBe("ABC");
  });

  it("handles semicolons in headers (15th_Data pattern)", () => {
    const csv = ";;;;;CUSIP,PORTFOLIO,INVNUM\nABC,PORT1,100";
    const result = parseCSV(csv);
    // After sanitization, the first header should be CUSIP
    expect(result.sanitizedHeaders[0]).toBe("CUSIP");
  });

  it("skips empty lines", () => {
    const csv = "CUSIP,PORTFOLIO\nABC,PORT1\n\nDEF,PORT2\n";
    const result = parseCSV(csv);
    expect(result.rows).toHaveLength(2);
  });
});

describe("parseNumericValue", () => {
  it("parses a simple number", () => {
    expect(parseNumericValue("100")).toBe(100);
  });

  it("parses a number with commas", () => {
    expect(parseNumericValue("1,234,567.89")).toBe(1234567.89);
  });

  it("returns null for empty string", () => {
    expect(parseNumericValue("")).toBeNull();
  });

  it("returns null for null", () => {
    expect(parseNumericValue(null)).toBeNull();
  });

  it("returns null for non-numeric string", () => {
    expect(parseNumericValue("abc")).toBeNull();
  });

  it("handles negative numbers", () => {
    expect(parseNumericValue("-500.25")).toBe(-500.25);
  });

  it("handles numbers with leading/trailing whitespace", () => {
    expect(parseNumericValue("  100.5  ")).toBe(100.5);
  });
});

// ─── Column Matching Tests ──────────────────────────────────────────

describe("matchColumns", () => {
  const contract = parseSchemaContract(DEFAULT_SCHEMA_YAML);

  it("matches exact column names", () => {
    const headers = ["CUSIP", "PORTFOLIO", "INVNUM", "PRICE"];
    const results = matchColumns(headers, contract);
    expect(results).toHaveLength(4);
    expect(results[0].method).toBe("EXACT");
    expect(results[0].expectedColumn).toBe("CUSIP");
    expect(results[0].confidence).toBe(100);
  });

  it("matches case-insensitive column names", () => {
    const headers = ["cusip", "portfolio"];
    const results = matchColumns(headers, contract);
    // Should match via alias/sanitization
    expect(results[0].expectedColumn).toBe("CUSIP");
    expect(results[0].confidence).toBeGreaterThanOrEqual(95);
  });

  it("marks extra columns as EXTRA", () => {
    const headers = ["CUSIP", "UNKNOWN_COL"];
    const results = matchColumns(headers, contract);
    const extra = results.find((r) => r.vendorColumn === "UNKNOWN_COL");
    expect(extra).toBeDefined();
    expect(extra!.method).toBe("EXTRA");
    expect(extra!.expectedColumn).toBeNull();
  });

  it("handles the 10 standard columns from 14th_Data", () => {
    const headers = [
      "CUSIP",
      "PORTFOLIO",
      "INVNUM",
      "MATURITY",
      "DESC_1",
      "MKT_VALUE",
      "CUR_FACE",
      "ORIG_FACE",
      "PRICE",
      "WAL",
    ];
    const results = matchColumns(headers, contract);
    expect(results).toHaveLength(10);
    const exactMatches = results.filter((r) => r.method === "EXACT");
    expect(exactMatches.length).toBe(10);
  });


  it("handles the 11 columns from 15th_Data (with COUPON as extra)", () => {
    const headers = [
      "CUSIP",
      "PORTFOLIO",
      "INVNUM",
      "MATURITY",
      "DESC_1",
      "MKT_VALUE",
      "CUR_FACE",
      "ORIG_FACE",
      "PRICE",
      "WAL",
      "COUPON",  // This is extra in 14th CSV schema
    ];
    const results = matchColumns(headers, contract);
    expect(results).toHaveLength(11);
    const couponResult = results.find((r) => r.vendorColumn === "COUPON");
    expect(couponResult?.method).toBe("EXTRA");  // COUPON is not in 14th schema
    const otherMatches = results.filter((r) => r.vendorColumn !== "COUPON");
    const allOthersMatched = otherMatches.every(
      (r) => r.method === "EXACT" || r.method === "SANITIZATION"
    );
    expect(allOthersMatched).toBe(true);
  });




















});

// ─── Schema Contract Parsing Tests ──────────────────────────────────

describe("parseSchemaContract", () => {
  it("parses the default YAML contract", () => {
    const contract = parseSchemaContract(DEFAULT_SCHEMA_YAML);
    expect(contract.contract.vendorId).toBe("V001");
    expect(contract.schema.fields).toHaveLength(10);  // 14th CSV has 10 fields (no COUPON)
    expect(contract.qualityRules.length).toBeGreaterThan(0);
  });

  it("has correct field definitions", () => {
    const contract = parseSchemaContract(DEFAULT_SCHEMA_YAML);
    const cusipField = contract.schema.fields.find((f) => f.name === "CUSIP");
    expect(cusipField).toBeDefined();
    expect(cusipField!.type).toBe("string");
    expect(cusipField!.required).toBe(true);
    expect(cusipField!.primaryKey).toBe(true);
  });

  it("has quality thresholds", () => {
    const contract = parseSchemaContract(DEFAULT_SCHEMA_YAML);
    expect(contract.qualityThresholds).toBeDefined();
    expect(contract.qualityThresholds!.fileReject).toBe(50);
  });

  it("has column mappings", () => {
    const contract = parseSchemaContract(DEFAULT_SCHEMA_YAML);
    expect(contract.columnMappings.CUSIP).toContain("cusip");
    expect(contract.columnMappings.PORTFOLIO).toContain("portfolio");
  });
});

// ─── Map Row to Schema Tests ────────────────────────────────────────

describe("mapRowToSchema", () => {
  it("maps row data using exact column matches", () => {
    const row = { CUSIP: "ABC123", PORTFOLIO: "PORT1", PRICE: "99.5" };
    const matches: ColumnMatchResult[] = [
      { vendorColumn: "CUSIP", expectedColumn: "CUSIP", confidence: 100, method: "EXACT" },
      { vendorColumn: "PORTFOLIO", expectedColumn: "PORTFOLIO", confidence: 100, method: "EXACT" },
      { vendorColumn: "PRICE", expectedColumn: "PRICE", confidence: 100, method: "EXACT" },
    ];
    const mapped = mapRowToSchema(row, matches);
    expect(mapped.CUSIP).toBe("ABC123");
    expect(mapped.PORTFOLIO).toBe("PORT1");
    expect(mapped.PRICE).toBe("99.5");
  });

  it("excludes EXTRA columns from mapping", () => {
    const row = { CUSIP: "ABC123", UNKNOWN: "xyz" };
    const matches: ColumnMatchResult[] = [
      { vendorColumn: "CUSIP", expectedColumn: "CUSIP", confidence: 100, method: "EXACT" },
      { vendorColumn: "UNKNOWN", expectedColumn: null, confidence: 0, method: "EXTRA" },
    ];
    const mapped = mapRowToSchema(row, matches);
    expect(mapped.CUSIP).toBe("ABC123");
    expect(mapped["UNKNOWN"]).toBeUndefined();
  });
});

// ─── Quality Check Tests ────────────────────────────────────────────

describe("runQualityChecks", () => {
  const contract = parseSchemaContract(DEFAULT_SCHEMA_YAML);

  it("passes all checks for a clean record", () => {
    const row: Record<string, string | null> = {
      CUSIP: "31394JY35",
      PORTFOLIO: "FHLB",
      INVNUM: "1",
      MATURITY: "01/01/2030",
      DESC_1: "FNMA 30YR",
      MKT_VALUE: "1000000",
      CUR_FACE: "1000000",
      ORIG_FACE: "1000000",
      PRICE: "99.5",
      WAL: "5.2",
      COUPON: "3.5",
    };
    const checks = runQualityChecks(row, contract);
    const failed = checks.filter((c) => c.status === "FAILED");
    expect(failed.length).toBe(0);
  });

  it("detects NOT_NULL violation", () => {
    const row: Record<string, string | null> = {
      CUSIP: null,
      PORTFOLIO: "FHLB",
      INVNUM: "1",
      MATURITY: "01/01/2030",
      DESC_1: "Test",
      MKT_VALUE: "1000000",
      CUR_FACE: "1000000",
      ORIG_FACE: "1000000",
      PRICE: "99.5",
      WAL: "5.2",
      COUPON: "3.5",
    };
    const checks = runQualityChecks(row, contract);
    const cusipNull = checks.find(
      (c) => c.ruleName === "NOT_NULL" && c.fieldName === "CUSIP" && c.status === "FAILED"
    );
    expect(cusipNull).toBeDefined();
  });

  it("detects TYPE_CHECK violation for non-numeric INVNUM", () => {
    const row: Record<string, string | null> = {
      CUSIP: "ABC123",
      PORTFOLIO: "FHLB",
      INVNUM: "not_a_number",
      MATURITY: "01/01/2030",
      DESC_1: "Test",
      MKT_VALUE: "1000000",
      CUR_FACE: "1000000",
      ORIG_FACE: "1000000",
      PRICE: "99.5",
      WAL: "5.2",
      COUPON: null,
    };
    const checks = runQualityChecks(row, contract);
    const typeCheck = checks.find(
      (c) => c.ruleName === "TYPE_CHECK" && c.fieldName === "INVNUM" && c.status === "FAILED"
    );
    expect(typeCheck).toBeDefined();
  });

  it("detects RANGE_CHECK violation for out-of-range PRICE", () => {
    const row: Record<string, string | null> = {
      CUSIP: "ABC123",
      PORTFOLIO: "FHLB",
      INVNUM: "1",
      MATURITY: "01/01/2030",
      DESC_1: "Test",
      MKT_VALUE: "1000000",
      CUR_FACE: "1000000",
      ORIG_FACE: "1000000",
      PRICE: "-50",
      WAL: "5.2",
      COUPON: "3.5",
    };
    const checks = runQualityChecks(row, contract);
    const rangeCheck = checks.find(
      (c) => c.ruleName === "RANGE_CHECK" && c.fieldName === "PRICE" && c.status === "FAILED"
    );
    expect(rangeCheck).toBeDefined();
  });

  it("detects DAY_OVER_DAY warning with large change", () => {
    const row: Record<string, string | null> = {
      CUSIP: "ABC123",
      PORTFOLIO: "FHLB",
      INVNUM: "1",
      MATURITY: "01/01/2030",
      DESC_1: "Test",
      MKT_VALUE: "1000000",
      CUR_FACE: "1000000",
      ORIG_FACE: "1000000",
      PRICE: "99.5",
      WAL: "5.2",
      COUPON: "3.5",
    };
    const priorRow: Record<string, string | null> = {
      CUSIP: "ABC123",
      PORTFOLIO: "FHLB",
      INVNUM: "1",
      MATURITY: "01/01/2030",
      DESC_1: "Test",
      MKT_VALUE: "100",
      CUR_FACE: "1000000",
      ORIG_FACE: "1000000",
      PRICE: "10",
      WAL: "5.2",
      COUPON: "3.5",
    };
    const checks = runQualityChecks(row, contract, priorRow);
    const dodCheck = checks.find(
      (c) => c.ruleName === "DAY_OVER_DAY" && c.status === "WARNING"
    );
    expect(dodCheck).toBeDefined();
  });
});

// ─── Quality Score Tests ────────────────────────────────────────────

describe("calculateQualityScore", () => {
  it("returns 100 for all passed checks", () => {
    const checks = [
      { ruleName: "NOT_NULL", fieldName: "CUSIP", status: "PASSED" as const, severity: "HIGH" as const, message: "ok" },
      { ruleName: "TYPE_CHECK", fieldName: "PRICE", status: "PASSED" as const, severity: "HIGH" as const, message: "ok" },
    ];
    expect(calculateQualityScore(checks)).toBe(100);
  });

  it("deducts 20 for HIGH severity failure", () => {
    const checks = [
      { ruleName: "NOT_NULL", fieldName: "CUSIP", status: "FAILED" as const, severity: "HIGH" as const, message: "fail" },
    ];
    expect(calculateQualityScore(checks)).toBe(80);
  });

  it("deducts 10 for MEDIUM severity failure", () => {
    const checks = [
      { ruleName: "RANGE_CHECK", fieldName: "PRICE", status: "FAILED" as const, severity: "MEDIUM" as const, message: "fail" },
    ];
    expect(calculateQualityScore(checks)).toBe(90);
  });

  it("deducts 5 for LOW severity failure", () => {
    const checks = [
      { ruleName: "EXPECTED_MOVEMENT", fieldName: "MKT_VALUE", status: "FAILED" as const, severity: "LOW" as const, message: "fail" },
    ];
    expect(calculateQualityScore(checks)).toBe(95);
  });

  it("deducts 2 for WARNING", () => {
    const checks = [
      { ruleName: "DAY_OVER_DAY", fieldName: "MKT_VALUE", status: "WARNING" as const, severity: "MEDIUM" as const, message: "warn" },
    ];
    expect(calculateQualityScore(checks)).toBe(98);
  });

  it("never goes below 0", () => {
    const checks = Array.from({ length: 10 }, (_, i) => ({
      ruleName: "NOT_NULL",
      fieldName: `FIELD_${i}`,
      status: "FAILED" as const,
      severity: "HIGH" as const,
      message: "fail",
    }));
    expect(calculateQualityScore(checks)).toBe(0);
  });
});

// ─── Adjustment Generation Tests ────────────────────────────────────

describe("generateAdjustments", () => {
  const contract = parseSchemaContract(DEFAULT_SCHEMA_YAML);

  it("generates NULL_FIX adjustment with prior day value", () => {
    const row: Record<string, string | null> = {
      CUSIP: null,
      PORTFOLIO: "FHLB",
      INVNUM: "1",
      MKT_VALUE: "1000",
      CUR_FACE: "1000",
      ORIG_FACE: "1000",
      PRICE: "99.5",
    };
    const checks = [
      {
        ruleName: "NOT_NULL",
        fieldName: "CUSIP",
        status: "FAILED" as const,
        severity: "HIGH" as const,
        message: "CUSIP is null",
      },
    ];
    const priorRow = { CUSIP: "ABC123", PORTFOLIO: "FHLB" };
    const adjustments = generateAdjustments(row, checks, contract, priorRow);
    const nullFix = adjustments.find((a) => a.adjustmentType === "NULL_FIX");
    expect(nullFix).toBeDefined();
    expect(nullFix!.correctedValue).toBe("ABC123");
    expect(nullFix!.confidence).toBe(85);
  });

  it("generates TYPE_CONVERT adjustment for comma-formatted numbers", () => {
    const row: Record<string, string | null> = {
      CUSIP: "ABC",
      PORTFOLIO: "FHLB",
      INVNUM: "1,234",
      MKT_VALUE: "1000",
      CUR_FACE: "1000",
      ORIG_FACE: "1000",
      PRICE: "99.5",
    };
    const checks = [
      {
        ruleName: "TYPE_CHECK",
        fieldName: "INVNUM",
        status: "FAILED" as const,
        severity: "HIGH" as const,
        message: "type mismatch",
      },
    ];
    const adjustments = generateAdjustments(row, checks, contract);
    const typeFix = adjustments.find((a) => a.adjustmentType === "TYPE_CONVERT");
    expect(typeFix).toBeDefined();
    expect(typeFix!.correctedValue).toBe("1234");
    expect(typeFix!.confidence).toBe(95);
  });
});

// ─── Duplicate Detection Tests ──────────────────────────────────────

describe("findDuplicates", () => {
  it("detects duplicate records by key fields", () => {
    const rows = [
      { CUSIP: "ABC", PORTFOLIO: "P1", INVNUM: "1" },
      { CUSIP: "DEF", PORTFOLIO: "P2", INVNUM: "2" },
      { CUSIP: "ABC", PORTFOLIO: "P1", INVNUM: "1" },
    ];
    const dups = findDuplicates(rows, ["CUSIP", "PORTFOLIO", "INVNUM"]);
    expect(dups.has(0)).toBe(true);
    expect(dups.has(2)).toBe(true);
    expect(dups.has(1)).toBe(false);
  });

  it("returns empty set when no duplicates", () => {
    const rows = [
      { CUSIP: "ABC", PORTFOLIO: "P1", INVNUM: "1" },
      { CUSIP: "DEF", PORTFOLIO: "P2", INVNUM: "2" },
    ];
    const dups = findDuplicates(rows, ["CUSIP", "PORTFOLIO", "INVNUM"]);
    expect(dups.size).toBe(0);
  });
});
