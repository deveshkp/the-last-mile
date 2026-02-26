-- Clean all tables for fresh ingestion
SET FOREIGN_KEY_CHECKS = 0;

TRUNCATE TABLE audit_logs;
TRUNCATE TABLE vendor_feedback;
TRUNCATE TABLE error_log;
TRUNCATE TABLE final_data;
TRUNCATE TABLE adjustments;
TRUNCATE TABLE quality_checks;
TRUNCATE TABLE raw_data;
TRUNCATE TABLE column_mappings;
TRUNCATE TABLE batches;

SET FOREIGN_KEY_CHECKS = 1;

SELECT 'Database cleaned successfully!' as status;
