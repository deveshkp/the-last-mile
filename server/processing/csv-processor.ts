import Papa from "papaparse";
import Fuse from "fuse.js";
import yaml from "js-yaml";
import type { SchemaContract, SchemaField, ColumnMatchResult } from "../../shared/pipeline-types";

// ─── Header Sanitization ─────────────────────────────────────────────
export function sanitizeHeader(header: string): string {
  // Strip BOM (U+FEFF), semicolons, and other special chars
  let clean = header
    .replace(/\uFEFF/g, "")
    .replace(/\u00FF/g, "")
    .replace(/^[;\s]+/, "")  // leading semicolons and whitespace
    .replace(/[#@$]/g, "")
    .trim();
  return clean;
}

export function sanitizeHeaders(headers: string[]): string[] {
  return headers.map(sanitizeHeader);
}

// ─── CSV Parsing ─────────────────────────────────────────────────────
export interface ParsedCSV {
  headers: string[];
  sanitizedHeaders: string[];
  rows: Record<string, string>[];
  errors: string[];
}

export function parseCSV(csvContent: string): ParsedCSV {
  // Strip BOM from content
  let content = csvContent.replace(/^\uFEFF/, "").replace(/^\u00FF/, "");

  const result = Papa.parse(content, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h: string) => sanitizeHeader(h),
  });

  const headers = result.meta.fields || [];
  const sanitized = sanitizeHeaders(headers);
  const errors = result.errors.map(
    (e: any) => `Row ${e.row}: ${e.message}`
  );

  return {
    headers,
    sanitizedHeaders: sanitized,
    rows: result.data as Record<string, string>[],
    errors,
  };
}

// ─── Parse Numeric Values (handle commas) ────────────────────────────
export function parseNumericValue(val: string | null | undefined): number | null {
  if (val === null || val === undefined || val === "") return null;
  // Strip commas, semicolons, and other non-numeric chars (except .-+eE for scientific notation)
  const cleaned = String(val)
    .replace(/,/g, "")
    .replace(/;+/g, "")
    .replace(/[^0-9.\-+eE]/g, "")
    .trim();
  if (cleaned === "" || cleaned === "." || cleaned === "-") return null;
  const num = Number(cleaned);
  return isNaN(num) ? null : num;
}

// ─── Schema Detection & Column Matching ──────────────────────────────
export function matchColumns(
  csvHeaders: string[],
  contract: SchemaContract
): ColumnMatchResult[] {
  const expectedFields = contract.schema.fields.map((f) => f.name);
  const mappings = contract.columnMappings || {};
  const results: ColumnMatchResult[] = [];

  // Build a lookup of all aliases
  const aliasMap: Record<string, string> = {};
  for (const [expected, aliases] of Object.entries(mappings)) {
    for (const alias of aliases) {
      aliasMap[alias.toLowerCase()] = expected;
    }
    aliasMap[expected.toLowerCase()] = expected;
  }

  // Build Fuse index for fuzzy matching
  const fuseItems = expectedFields.map((f) => ({ name: f }));
  const fuse = new Fuse(fuseItems, {
    keys: ["name"],
    threshold: 0.4,
    includeScore: true,
  });

  for (const header of csvHeaders) {
    const headerLower = header.toLowerCase().trim();

    // 1. Exact match
    if (expectedFields.includes(header)) {
      results.push({
        vendorColumn: header,
        expectedColumn: header,
        confidence: 100,
        method: "EXACT",
      });
      continue;
    }

    // 2. Case-insensitive exact match
    const exactMatch = expectedFields.find(
      (f) => f.toLowerCase() === headerLower
    );
    if (exactMatch) {
      results.push({
        vendorColumn: header,
        expectedColumn: exactMatch,
        confidence: 98,
        method: "SANITIZATION",
      });
      continue;
    }

    // 3. Alias lookup
    if (aliasMap[headerLower]) {
      results.push({
        vendorColumn: header,
        expectedColumn: aliasMap[headerLower],
        confidence: 95,
        method: "SANITIZATION",
      });
      continue;
    }

    // 4. Fuzzy match
    const fuseResult = fuse.search(header);
    if (fuseResult.length > 0 && fuseResult[0].score !== undefined) {
      const confidence = Math.round((1 - fuseResult[0].score) * 100);
      if (confidence >= 60) {
        results.push({
          vendorColumn: header,
          expectedColumn: fuseResult[0].item.name,
          confidence,
          method: "FUZZY",
        });
        continue;
      }
    }

    // 5. Extra column
    results.push({
      vendorColumn: header,
      expectedColumn: null,
      confidence: 0,
      method: "EXTRA",
    });
  }

  return results;
}

// ─── Parse YAML Contract ─────────────────────────────────────────────
export function parseSchemaContract(yamlStr: string): SchemaContract {
  const doc = yaml.load(yamlStr) as any;
  return {
    contract: doc.contract || {},
    schema: doc.schema || { fields: [] },
    qualityRules: doc.qualityRules || [],
    sanitization: doc.sanitization || {
      stripBom: true,
      stripSpecialChars: [],
      trimWhitespace: true,
      normalizeCase: "lowercase_headers",
    },
    columnMappings: doc.columnMappings || {},
    qualityThresholds: doc.qualityThresholds || {
      fileReject: 50,
      fileWarning: 80,
      recordAutoFix: 90,
    },
    rejectionRules: doc.rejectionRules || {},
  };
}

// ─── Map Row Data Using Column Matches ───────────────────────────────
export function mapRowToSchema(
  row: Record<string, string>,
  columnMatches: ColumnMatchResult[]
): Record<string, string | null> {
  const mapped: Record<string, string | null> = {};
  for (const match of columnMatches) {
    if (match.expectedColumn && match.method !== "EXTRA") {
      const val = row[match.vendorColumn];
      mapped[match.expectedColumn] = val !== undefined ? val : null;
    }
  }
  return mapped;
}
