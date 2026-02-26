CREATE TABLE `adjustments` (
	`id` int AUTO_INCREMENT NOT NULL,
	`rawDataId` int NOT NULL,
	`batchId` varchar(50) NOT NULL,
	`vendorId` varchar(20) NOT NULL,
	`fieldName` varchar(100) NOT NULL,
	`originalValue` text,
	`correctedValue` text,
	`adjustmentType` enum('NULL_FIX','TYPE_CONVERT','COLUMN_RENAME','SCHEMA_ADAPT','RANGE_FIX','FORMAT_FIX') NOT NULL,
	`correctionMethod` enum('RULE_ENGINE','FUZZY_MATCH','AI_COPILOT','MANUAL_OVERRIDE') NOT NULL,
	`ruleViolated` varchar(50),
	`confidence` decimal(5,2),
	`severity` enum('HIGH','MEDIUM','LOW') NOT NULL,
	`scope` enum('FIELD_LEVEL','RECORD_LEVEL','FILE_LEVEL') NOT NULL DEFAULT 'FIELD_LEVEL',
	`extraCols` json,
	`priorDayValue` text,
	`aiReasoning` text,
	`patternId` varchar(50),
	`adjustmentStatus` enum('PENDING','AUTO_APPROVED','MANUALLY_APPROVED','REJECTED') NOT NULL DEFAULT 'PENDING',
	`approvedBy` int,
	`approvalNotes` text,
	`approvedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `adjustments_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `audit_logs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`eventType` varchar(50) NOT NULL,
	`entityType` enum('BATCH','RECORD','ADJUSTMENT','SCHEMA','RULE') NOT NULL,
	`entityId` varchar(50),
	`batchId` varchar(50),
	`vendorId` varchar(20),
	`fieldName` varchar(100),
	`oldValue` text,
	`newValue` text,
	`ruleViolated` varchar(50),
	`actionBy` varchar(100),
	`actionSource` enum('SYSTEM','RULE_ENGINE','AI_COPILOT','FUZZY_MATCH','USER') NOT NULL,
	`auditSeverity` enum('INFO','WARNING','ERROR','CRITICAL') NOT NULL DEFAULT 'INFO',
	`details` json,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `audit_logs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `batches` (
	`id` int AUTO_INCREMENT NOT NULL,
	`batchId` varchar(50) NOT NULL,
	`vendorId` varchar(20) NOT NULL,
	`fileName` varchar(255) NOT NULL,
	`recordCount` int DEFAULT 0,
	`status` enum('UPLOADED','PROCESSING','COMPLETED','PARTIAL','FAILED','VENDOR_RETURN') NOT NULL DEFAULT 'UPLOADED',
	`qualityScoreAvg` decimal(5,2),
	`recordsPassed` int DEFAULT 0,
	`recordsFailed` int DEFAULT 0,
	`recordsPending` int DEFAULT 0,
	`schemaVersionId` int,
	`uploadedBy` varchar(100),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`completedAt` timestamp,
	CONSTRAINT `batches_id` PRIMARY KEY(`id`),
	CONSTRAINT `batches_batchId_unique` UNIQUE(`batchId`)
);
--> statement-breakpoint
CREATE TABLE `column_mappings` (
	`id` int AUTO_INCREMENT NOT NULL,
	`vendorId` varchar(20) NOT NULL,
	`vendorColumn` varchar(100) NOT NULL,
	`expectedColumn` varchar(100) NOT NULL,
	`matchConfidence` decimal(5,2),
	`matchMethod` enum('EXACT','FUZZY','SANITIZATION','MANUAL') NOT NULL,
	`timesSeen` int DEFAULT 1,
	`approvedBy` int,
	`isActive` boolean DEFAULT true,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `column_mappings_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `error_log` (
	`id` int AUTO_INCREMENT NOT NULL,
	`rawDataId` int,
	`batchId` varchar(50) NOT NULL,
	`vendorId` varchar(20) NOT NULL,
	`rawJson` json,
	`rejectionReason` text,
	`rejectedBy` int,
	`rejectionNotes` text,
	`relatedAdjustmentIds` json,
	`errorStatus` enum('OPEN','ESCALATED','RESOLVED','CLOSED') NOT NULL DEFAULT 'OPEN',
	`escalatedTo` varchar(100),
	`resolvedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `error_log_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `final_data` (
	`id` int AUTO_INCREMENT NOT NULL,
	`rawDataId` int,
	`batchId` varchar(50) NOT NULL,
	`vendorId` varchar(20) NOT NULL,
	`cusip` varchar(20),
	`portfolio` varchar(50),
	`invnum` int,
	`maturity` varchar(20),
	`desc1` varchar(255),
	`mktValue` decimal(18,2),
	`curFace` decimal(18,2),
	`origFace` decimal(18,2),
	`price` decimal(12,4),
	`wal` decimal(8,2),
	`coupon` decimal(8,4),
	`qualityScore` decimal(5,2),
	`adjustmentsApplied` int DEFAULT 0,
	`approvalStatus` enum('AUTO_APPROVED','MANUALLY_APPROVED','DIRECT_PASS') NOT NULL DEFAULT 'DIRECT_PASS',
	`approvedBy` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `final_data_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `quality_checks` (
	`id` int AUTO_INCREMENT NOT NULL,
	`rawDataId` int NOT NULL,
	`batchId` varchar(50) NOT NULL,
	`ruleName` varchar(50) NOT NULL,
	`fieldName` varchar(100),
	`status` enum('PASSED','FAILED','WARNING') NOT NULL,
	`severity` enum('HIGH','MEDIUM','LOW') NOT NULL,
	`expectedValue` text,
	`actualValue` text,
	`priorDayValue` text,
	`message` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `quality_checks_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `raw_data` (
	`id` int AUTO_INCREMENT NOT NULL,
	`batchId` varchar(50) NOT NULL,
	`vendorId` varchar(20) NOT NULL,
	`rowNumber` int NOT NULL,
	`rawJson` json NOT NULL,
	`detectedColumns` json,
	`status` enum('STAGED','PROCESSING','PASSED','FAILED','ADJUSTED') NOT NULL DEFAULT 'STAGED',
	`qualityScore` decimal(5,2),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `raw_data_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `schema_versions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`vendorId` varchar(20) NOT NULL,
	`version` int NOT NULL,
	`schemaYaml` text NOT NULL,
	`fieldsJson` json,
	`qualityRulesJson` json,
	`status` enum('ACTIVE','DEPRECATED','DRAFT') NOT NULL DEFAULT 'DRAFT',
	`changeReason` varchar(255),
	`jiraTicketId` varchar(50),
	`approvedBy` int,
	`effectiveDate` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `schema_versions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `vendor_feedback` (
	`id` int AUTO_INCREMENT NOT NULL,
	`batchId` varchar(50) NOT NULL,
	`vendorId` varchar(20) NOT NULL,
	`fileName` varchar(255),
	`qualityScore` decimal(5,2),
	`totalRecords` int,
	`failedRecords` int,
	`failureSummary` json,
	`annotatedCsvUrl` varchar(500),
	`reportUrl` varchar(500),
	`aiNarrative` text,
	`feedbackStatus` enum('GENERATED','SENT','ACKNOWLEDGED','RESUBMITTED') NOT NULL DEFAULT 'GENERATED',
	`resubmissionDeadline` timestamp,
	`resubmittedBatchId` varchar(50),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`sentAt` timestamp,
	CONSTRAINT `vendor_feedback_id` PRIMARY KEY(`id`)
);
