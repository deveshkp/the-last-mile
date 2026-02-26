// ─── Schema Contract Types ───────────────────────────────────────────
export interface SchemaField {
  name: string;
  type: "string" | "integer" | "float" | "decimal" | "date" | "enum";
  required: boolean;
  primaryKey?: boolean;
  maxLength?: number;
  min?: number;
  max?: number;
  format?: string;
  alternateFormats?: string[];
  aliases?: string[];
  values?: string[]; // for enum type
  nullRule?: string;
}

export interface QualityRule {
  rule: string;
  fields: string[];
  severity: "HIGH" | "MEDIUM" | "LOW";
  thresholdPercent?: number;
}

export interface SchemaContract {
  contract: {
    vendorId: string;
    vendorName: string;
    version: number;
    effectiveDate: string;
    approvedBy?: string;
  };
  schema: {
    fields: SchemaField[];
  };
  qualityRules: QualityRule[];
  sanitization: {
    stripBom: boolean;
    stripSpecialChars: string[];
    trimWhitespace: boolean;
    normalizeCase: string;
  };
  columnMappings: Record<string, string[]>;
  qualityThresholds?: {
    fileReject: number;
    fileWarning: number;
    recordAutoFix: number;
  };
  rejectionRules?: {
    extraColumns?: string[];
    specialCharacterThreshold?: number;
    semicolonThreshold?: number;
  };
}

// ─── Processing Types ────────────────────────────────────────────────
export interface ColumnMatchResult {
  vendorColumn: string;
  expectedColumn: string | null;
  confidence: number;
  method: "EXACT" | "FUZZY" | "SANITIZATION" | "MANUAL" | "EXTRA";
}

export interface QualityCheckResult {
  ruleName: string;
  fieldName: string;
  status: "PASSED" | "FAILED" | "WARNING";
  severity: "HIGH" | "MEDIUM" | "LOW";
  expectedValue?: string;
  actualValue?: string;
  priorDayValue?: string;
  message: string;
}

export interface AdjustmentSuggestion {
  fieldName: string;
  originalValue: string | null;
  correctedValue: string | null;
  adjustmentType: "NULL_FIX" | "TYPE_CONVERT" | "COLUMN_RENAME" | "SCHEMA_ADAPT" | "RANGE_FIX" | "FORMAT_FIX";
  correctionMethod: "RULE_ENGINE" | "FUZZY_MATCH" | "AI_COPILOT" | "MANUAL_OVERRIDE";
  ruleViolated: string;
  confidence: number;
  severity: "HIGH" | "MEDIUM" | "LOW";
  scope: "FIELD_LEVEL" | "RECORD_LEVEL" | "FILE_LEVEL";
  aiReasoning?: string;
  patternId?: string;
  priorDayValue?: string;
}

export interface ProcessingResult {
  batchId: string;
  totalRecords: number;
  passed: number;
  failed: number;
  pending: number;
  qualityScoreAvg: number;
  schemaChanges: ColumnMatchResult[];
  fileRejected: boolean;
}

// ─── Default YAML Contract ───────────────────────────────────────────
export const DEFAULT_SCHEMA_YAML = `contract:
  vendorId: V001
  vendorName: "VendorX Financial Services"
  version: 1
  effectiveDate: "2026-02-23"
  approvedBy: "SYSTEM"
  description: "Schema contract extracted from 14th_Data.csv (good file)"
  sourceFile: "14th_Data.csv"

schema:
  fields:
    - name: CUSIP
      type: string
      required: true
      primaryKey: true
      maxLength: 20
      description: "Committee on Uniform Security Identification Procedures"

    - name: PORTFOLIO
      type: string
      required: true
      maxLength: 50
      aliases: [portfolio, port, portf_list]
      description: "Portfolio identifier"

    - name: INVNUM
      type: integer
      required: true
      aliases: [inv_num, inventory_number]
      description: "Inventory number"

    - name: MATURITY
      type: date
      required: true
      format: "MM/DD/YYYY"
      alternateFormats: ["YYYY-MM-DD", "DD-MM-YYYY"]
      aliases: [maturity_date, mat_date]
      description: "Maturity date of the security"

    - name: DESC_1
      type: string
      required: false
      maxLength: 255
      aliases: [description, desc, desc1]
      description: "Security description"

    - name: MKT_VALUE
      type: decimal
      required: true
      min: -999999999999
      max: 999999999999
      aliases: [market_value, mkt_val, mv]
      description: "Market value"

    - name: CUR_FACE
      type: decimal
      required: true
      min: 0
      max: 999999999999
      aliases: [current_face, cur_face_amt]
      description: "Current face amount"

    - name: ORIG_FACE
      type: decimal
      required: true
      min: 0
      max: 999999999999
      aliases: [original_face, orig_face_amt]
      description: "Original face amount"

    - name: PRICE
      type: decimal
      required: true
      min: 0
      max: 999999
      aliases: [mkt_price, market_price]
      description: "Market price"

    - name: WAL
      type: decimal
      required: false
      min: 0
      max: 100
      aliases: [weighted_avg_life, avg_life]
      description: "Weighted average life"

qualityRules:
  - rule: NOT_NULL
    fields: [CUSIP, PORTFOLIO, INVNUM, MKT_VALUE, CUR_FACE, ORIG_FACE, PRICE]
    severity: HIGH
    description: "Required fields must not be null"

  - rule: TYPE_CHECK
    fields: [INVNUM, MKT_VALUE, CUR_FACE, ORIG_FACE, PRICE, WAL]
    severity: HIGH
    description: "Numeric fields must match expected data types"

  - rule: RANGE_CHECK
    fields: [PRICE, WAL, MKT_VALUE]
    severity: MEDIUM
    description: "Numeric values must fall within acceptable ranges"

  - rule: DAY_OVER_DAY
    fields: [MKT_VALUE, PRICE]
    thresholdPercent: 50
    severity: MEDIUM
    description: "Day-over-day changes must not exceed threshold"

  - rule: FORMAT_CHECK
    fields: [MATURITY]
    severity: MEDIUM
    description: "Date fields must match expected format"

  - rule: DUPLICATE_CHECK
    fields: [CUSIP, PORTFOLIO, INVNUM]
    severity: HIGH
    description: "Key fields must be unique within batch"

  - rule: EXPECTED_MOVEMENT
    fields: [MKT_VALUE]
    severity: LOW
    description: "Market value changes must be within expected bounds"

sanitization:
  stripBom: true
  stripSpecialChars: ["\\ufeff", ";", "#", "@", "$", "\u00ff"]
  trimWhitespace: true
  normalizeCase: lowercase_headers
  description: "Data sanitization rules for CSV processing"

columnMappings:
  CUSIP: [cusip, security_id, sec_id]
  PORTFOLIO: [portfolio, port, portf_list]
  INVNUM: [invnum, inv_num, inventory_number]
  MATURITY: [maturity, maturity_date, mat_date]
  DESC_1: [desc_1, description, desc, desc1]
  MKT_VALUE: [mkt_value, market_value, mkt_val, mv]
  CUR_FACE: [cur_face, current_face, cur_face_amt]
  ORIG_FACE: [orig_face, original_face, orig_face_amt]
  PRICE: [price, mkt_price, market_price]
  WAL: [wal, weighted_avg_life, avg_life]

rejectionRules:
  extraColumns:
    - COUPON
    - COUPON_RATE
    - CPG
    description: "Extra columns not in schema must trigger adjustment rejection"qualityThresholds:
  fileReject: 50
  fileWarning: 80
  recordAutoFix: 90
  extraColumnSeverity: HIGH
`;
