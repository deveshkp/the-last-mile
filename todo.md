# Project TODO

## Database & Schema
- [x] Create all 10+ database tables (batches, raw_data, schema_versions, column_mappings, quality_checks, adjustments, final_data, error_log, audit_logs, vendor_feedback)
- [x] Run migrations via webdev_execute_sql

## Backend - Processing Engine
- [x] CSV upload endpoint with BOM stripping, special char sanitization
- [x] Dynamic schema detection (compare CSV headers vs YAML contract)
- [x] Fuzzy matching engine for column name mismatches (Fuse.js)
- [x] Rule engine with 8+ quality check rules (NOT_NULL, TYPE_CHECK, RANGE_CHECK, DAY_OVER_DAY, EXPECTED_MOVEMENT, FORMAT_CHECK, ENUM_CHECK, DUPLICATE_CHECK)
- [x] Quality score calculation per record and per batch
- [x] Record routing logic (pass/fail/file-level rejection)
- [x] Adjustment creation with confidence scoring
- [x] Approval/rejection workflow (approve → final_data, reject → error_log)
- [x] Batch approve/reject for grouped adjustments
- [x] Manual value override support
- [x] Audit logging for all events
- [x] Fix String(null) → "null" bug in decimal field insertion
- [x] Fix parseNumericValue to strip semicolons from values

## Backend - AI Features
- [x] AI Contract Negotiator (schema change analysis, YAML diff, Jira ticket generation)
- [x] Pattern Memory (query past decisions, boost confidence, suggest auto-rules)
- [x] AI recommendations for ambiguous adjustment groups
- [x] AI-generated vendor feedback narrative for file-level rejections
- [x] Natural language audit trail query

## Backend - API Routes (tRPC)
- [x] pipeline.uploadCSV
- [x] pipeline.getBatches / getBatchDetail
- [x] pipeline.getQualityChecks (grouped)
- [x] pipeline.getAdjustments
- [x] pipeline.approveAdjustment / rejectAdjustment / batchApprove
- [x] pipeline.overrideValue
- [x] pipeline.getFinalData / getErrorLog
- [x] pipeline.getAuditTrail / askAudit
- [x] pipeline.getSchemaContract / getSchemaHistory / updateContract
- [x] pipeline.generateJiraTicket
- [x] pipeline.createAutoRule
- [x] pipeline.getVendorFeedback / generateVendorExport / updateFeedbackStatus

## Frontend - Dashboard UI
- [x] DashboardLayout with sidebar navigation
- [x] Overview tab (batch metrics, quality score charts, trend data)
- [x] Quality Checks tab (grouped failures, sample records, batch approve/reject)
- [x] Adjustments tab (pending adjustments, corrected values, override capability)
- [x] Audit Trail tab (complete event log, filterable, natural language query)
- [x] Schema tab (YAML contract viewer, version history, pending changes)
- [ ] AI Copilot panel (contextual, right-side, slides open with recommendations)
- [x] File upload component with drag-and-drop
- [x] Vendor feedback / file rejection view

## Seed Data & Testing
- [x] Seed default YAML schema contract for the sample data
- [x] Test with 14th_Data.csv (good file) - 100% quality score
- [x] Test with 15th_Data.csv (bad file - semicolons, extra column) - 98.48% quality score
- [x] Test with 16th_Data.csv (test file) - 99.68% quality score
- [x] Write vitest unit tests for core processing logic (45 tests passing)

## Record-wise Adjustments & Audit Trail Update
- [x] Backend: New API endpoint returning adjustments grouped by rawDataId with full row data
- [x] Adjustments UI: Show one row per CSV record with all fields visible
- [x] Adjustments UI: Group all failed rules per record with single approve/override/reject
- [x] Audit Trail: Include row number and full row record in audit log entries
- [x] Audit Trail UI: Show row number and expandable full record data
- [x] Switch LLM from Gemini to OpenAI (GPT-4o) in llm.ts
- [x] Update DEFAULT_SCHEMA_YAML to use 14th CSV (good file) as reference schema

 Extra-Column Rescue Workflow
- [ ] Add rescuedCols JSON column to adjustments table via migration
- [ ] Update pipeline to detect extra columns and create SCHEMA_ADAPT adjustments
- [ ] Store extra column values (e.g. COUPON) in rescuedCols JSON field
- [ ] Auto-generate Jira ticket template when extra columns detected
- [ ] Update Adjustments UI to show rescued columns with schema change badge
- [ ] Add approve (add to schema) / reject (drop column) actions for SCHEMA_ADAPT
- [ ] Test end-to-end with 15th CSV file (extra COUPON column)


