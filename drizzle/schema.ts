import {
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  varchar,
  json,
  decimal,
  boolean,
  date,
} from "drizzle-orm/mysql-core";

// ─── Users (from template) ───────────────────────────────────────────
export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

// ─── Batches ─────────────────────────────────────────────────────────
export const batches = mysqlTable("batches", {
  id: int("id").autoincrement().primaryKey(),
  batchId: varchar("batchId", { length: 50 }).notNull().unique(),
  vendorId: varchar("vendorId", { length: 20 }).notNull(),
  fileName: varchar("fileName", { length: 255 }).notNull(),
  recordCount: int("recordCount").default(0),
  status: mysqlEnum("status", [
    "UPLOADED",
    "PROCESSING",
    "COMPLETED",
    "PARTIAL",
    "FAILED",
    "VENDOR_RETURN",
  ])
    .default("UPLOADED")
    .notNull(),
  qualityScoreAvg: decimal("qualityScoreAvg", { precision: 5, scale: 2 }),
  recordsPassed: int("recordsPassed").default(0),
  recordsFailed: int("recordsFailed").default(0),
  recordsPending: int("recordsPending").default(0),
  schemaVersionId: int("schemaVersionId"),
  uploadedBy: varchar("uploadedBy", { length: 100 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  completedAt: timestamp("completedAt"),
});

export type Batch = typeof batches.$inferSelect;

// ─── Raw Data ────────────────────────────────────────────────────────
export const rawData = mysqlTable("raw_data", {
  id: int("id").autoincrement().primaryKey(),
  batchId: varchar("batchId", { length: 50 }).notNull(),
  vendorId: varchar("vendorId", { length: 20 }).notNull(),
  rowNumber: int("rowNumber").notNull(),
  rawJson: json("rawJson").notNull(),
  detectedColumns: json("detectedColumns"),
  status: mysqlEnum("status", [
    "STAGED",
    "PROCESSING",
    "PASSED",
    "FAILED",
    "ADJUSTED",
  ])
    .default("STAGED")
    .notNull(),
  qualityScore: decimal("qualityScore", { precision: 5, scale: 2 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type RawData = typeof rawData.$inferSelect;

// ─── Schema Versions ─────────────────────────────────────────────────
export const schemaVersions = mysqlTable("schema_versions", {
  id: int("id").autoincrement().primaryKey(),
  vendorId: varchar("vendorId", { length: 20 }).notNull(),
  version: int("version").notNull(),
  schemaYaml: text("schemaYaml").notNull(),
  fieldsJson: json("fieldsJson"),
  qualityRulesJson: json("qualityRulesJson"),
  status: mysqlEnum("status", ["ACTIVE", "DEPRECATED", "DRAFT"])
    .default("DRAFT")
    .notNull(),
  changeReason: varchar("changeReason", { length: 255 }),
  jiraTicketId: varchar("jiraTicketId", { length: 50 }),
  approvedBy: int("approvedBy"),
  effectiveDate: timestamp("effectiveDate"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type SchemaVersion = typeof schemaVersions.$inferSelect;

// ─── Column Mappings ─────────────────────────────────────────────────
export const columnMappings = mysqlTable("column_mappings", {
  id: int("id").autoincrement().primaryKey(),
  vendorId: varchar("vendorId", { length: 20 }).notNull(),
  vendorColumn: varchar("vendorColumn", { length: 100 }).notNull(),
  expectedColumn: varchar("expectedColumn", { length: 100 }).notNull(),
  matchConfidence: decimal("matchConfidence", { precision: 5, scale: 2 }),
  matchMethod: mysqlEnum("matchMethod", [
    "EXACT",
    "FUZZY",
    "SANITIZATION",
    "MANUAL",
  ]).notNull(),
  timesSeen: int("timesSeen").default(1),
  approvedBy: int("approvedBy"),
  isActive: boolean("isActive").default(true),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type ColumnMapping = typeof columnMappings.$inferSelect;

// ─── Quality Checks ──────────────────────────────────────────────────
export const qualityChecks = mysqlTable("quality_checks", {
  id: int("id").autoincrement().primaryKey(),
  rawDataId: int("rawDataId").notNull(),
  batchId: varchar("batchId", { length: 50 }).notNull(),
  ruleName: varchar("ruleName", { length: 50 }).notNull(),
  fieldName: varchar("fieldName", { length: 100 }),
  status: mysqlEnum("status", ["PASSED", "FAILED", "WARNING"]).notNull(),
  severity: mysqlEnum("severity", ["HIGH", "MEDIUM", "LOW"]).notNull(),
  expectedValue: text("expectedValue"),
  actualValue: text("actualValue"),
  priorDayValue: text("priorDayValue"),
  message: text("message"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type QualityCheck = typeof qualityChecks.$inferSelect;

// ─── Adjustments ─────────────────────────────────────────────────────
export const adjustments = mysqlTable("adjustments", {
  id: int("id").autoincrement().primaryKey(),
  rawDataId: int("rawDataId").notNull(),
  batchId: varchar("batchId", { length: 50 }).notNull(),
  vendorId: varchar("vendorId", { length: 20 }).notNull(),
  fieldName: varchar("fieldName", { length: 100 }).notNull(),
  originalValue: text("originalValue"),
  correctedValue: text("correctedValue"),
  adjustmentType: mysqlEnum("adjustmentType", [
    "NULL_FIX",
    "TYPE_CONVERT",
    "COLUMN_RENAME",
    "SCHEMA_ADAPT",
    "RANGE_FIX",
    "FORMAT_FIX",
  ]).notNull(),
  correctionMethod: mysqlEnum("correctionMethod", [
    "RULE_ENGINE",
    "FUZZY_MATCH",
    "AI_COPILOT",
    "MANUAL_OVERRIDE",
  ]).notNull(),
  ruleViolated: varchar("ruleViolated", { length: 50 }),
  confidence: decimal("confidence", { precision: 5, scale: 2 }),
  severity: mysqlEnum("severity", ["HIGH", "MEDIUM", "LOW"]).notNull(),
  scope: mysqlEnum("scope", ["FIELD_LEVEL", "RECORD_LEVEL", "FILE_LEVEL"])
    .default("FIELD_LEVEL")
    .notNull(),
  extraCols: json("extraCols"),
  rescuedCols: json("rescuedCols"),
  priorDayValue: text("priorDayValue"),
  aiReasoning: text("aiReasoning"),
  patternId: varchar("patternId", { length: 50 }),
  status: mysqlEnum("adjustmentStatus", [
    "PENDING",
    "AUTO_APPROVED",
    "MANUALLY_APPROVED",
    "REJECTED",
  ])
    .default("PENDING")
    .notNull(),
  approvedBy: int("approvedBy"),
  approvalNotes: text("approvalNotes"),
  approvedAt: timestamp("approvedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type Adjustment = typeof adjustments.$inferSelect;

// ─── Final Data ──────────────────────────────────────────────────────
export const finalData = mysqlTable("final_data", {
  id: int("id").autoincrement().primaryKey(),
  rawDataId: int("rawDataId"),
  batchId: varchar("batchId", { length: 50 }).notNull(),
  vendorId: varchar("vendorId", { length: 20 }).notNull(),
  cusip: varchar("cusip", { length: 20 }),
  portfolio: varchar("portfolio", { length: 50 }),
  invnum: int("invnum"),
  maturity: varchar("maturity", { length: 20 }),
  desc1: varchar("desc1", { length: 255 }),
  mktValue: decimal("mktValue", { precision: 18, scale: 2 }),
  curFace: decimal("curFace", { precision: 18, scale: 2 }),
  origFace: decimal("origFace", { precision: 18, scale: 2 }),
  price: decimal("price", { precision: 12, scale: 4 }),
  wal: decimal("wal", { precision: 8, scale: 2 }),
  coupon: decimal("coupon", { precision: 8, scale: 4 }),
  qualityScore: decimal("qualityScore", { precision: 5, scale: 2 }),
  adjustmentsApplied: int("adjustmentsApplied").default(0),
  approvalStatus: mysqlEnum("approvalStatus", [
    "AUTO_APPROVED",
    "MANUALLY_APPROVED",
    "DIRECT_PASS",
  ])
    .default("DIRECT_PASS")
    .notNull(),
  approvedBy: int("approvedBy"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type FinalData = typeof finalData.$inferSelect;

// ─── Error Log ───────────────────────────────────────────────────────
export const errorLog = mysqlTable("error_log", {
  id: int("id").autoincrement().primaryKey(),
  rawDataId: int("rawDataId"),
  batchId: varchar("batchId", { length: 50 }).notNull(),
  vendorId: varchar("vendorId", { length: 20 }).notNull(),
  rawJson: json("rawJson"),
  rejectionReason: text("rejectionReason"),
  rejectedBy: int("rejectedBy"),
  rejectionNotes: text("rejectionNotes"),
  relatedAdjustmentIds: json("relatedAdjustmentIds"),
  errorStatus: mysqlEnum("errorStatus", [
    "OPEN",
    "ESCALATED",
    "RESOLVED",
    "CLOSED",
  ])
    .default("OPEN")
    .notNull(),
  escalatedTo: varchar("escalatedTo", { length: 100 }),
  resolvedAt: timestamp("resolvedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type ErrorLog = typeof errorLog.$inferSelect;

// ─── Audit Logs ──────────────────────────────────────────────────────
export const auditLogs = mysqlTable("audit_logs", {
  id: int("id").autoincrement().primaryKey(),
  eventType: varchar("eventType", { length: 50 }).notNull(),
  entityType: mysqlEnum("entityType", [
    "BATCH",
    "RECORD",
    "ADJUSTMENT",
    "SCHEMA",
    "RULE",
  ]).notNull(),
  entityId: varchar("entityId", { length: 50 }),
  batchId: varchar("batchId", { length: 50 }),
  vendorId: varchar("vendorId", { length: 20 }),
  fieldName: varchar("fieldName", { length: 100 }),
  oldValue: text("oldValue"),
  newValue: text("newValue"),
  ruleViolated: varchar("ruleViolated", { length: 50 }),
  rowNumber: int("rowNumber"),
  rowData: json("rowData"),
  actionBy: varchar("actionBy", { length: 100 }),
  actionSource: mysqlEnum("actionSource", [
    "SYSTEM",
    "RULE_ENGINE",
    "AI_COPILOT",
    "FUZZY_MATCH",
    "USER",
  ]).notNull(),
  severity: mysqlEnum("auditSeverity", [
    "INFO",
    "WARNING",
    "ERROR",
    "CRITICAL",
  ])
    .default("INFO")
    .notNull(),
  details: json("details"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type AuditLog = typeof auditLogs.$inferSelect;

// ─── Vendor Feedback ─────────────────────────────────────────────────
export const vendorFeedback = mysqlTable("vendor_feedback", {
  id: int("id").autoincrement().primaryKey(),
  batchId: varchar("batchId", { length: 50 }).notNull(),
  vendorId: varchar("vendorId", { length: 20 }).notNull(),
  fileName: varchar("fileName", { length: 255 }),
  qualityScore: decimal("qualityScore", { precision: 5, scale: 2 }),
  totalRecords: int("totalRecords"),
  failedRecords: int("failedRecords"),
  failureSummary: json("failureSummary"),
  annotatedCsvUrl: varchar("annotatedCsvUrl", { length: 500 }),
  reportUrl: varchar("reportUrl", { length: 500 }),
  aiNarrative: text("aiNarrative"),
  status: mysqlEnum("feedbackStatus", [
    "GENERATED",
    "SENT",
    "ACKNOWLEDGED",
    "RESUBMITTED",
  ])
    .default("GENERATED")
    .notNull(),
  resubmissionDeadline: timestamp("resubmissionDeadline"),
  resubmittedBatchId: varchar("resubmittedBatchId", { length: 50 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  sentAt: timestamp("sentAt"),
});

export type VendorFeedback = typeof vendorFeedback.$inferSelect;
