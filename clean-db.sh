#!/bin/bash

echo "🧹 Cleaning database tables..."

# Detect which container to use
if docker ps | grep -q "pipeline-mysql-prod"; then
    CONTAINER="pipeline-mysql-prod"
elif docker ps | grep -q "data-pipeline-mysql"; then
    CONTAINER="data-pipeline-mysql"
else
    echo "❌ No MySQL container found running"
    exit 1
fi

echo "📦 Using container: $CONTAINER"

docker exec -i $CONTAINER mysql -uroot -ppassword data_pipeline_qa << 'EOF'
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

SELECT '✅ All tables cleaned successfully!' as status;
EOF

echo ""
echo "✅ Database is clean and ready for testing!"
