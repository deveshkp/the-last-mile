AI Edge 1 — Contract Negotiator: Analyzes schema changes, assesses downstream impact, drafts YAML contract updates, and generates Incidents. Turns schema chaos into governed process.

Flow 

Records fail quality checks, it's not a record-level problem anymore — it's a vendor-level problem. Let me think through this architecturally.
THE THRESHOLD PRINCIPLE
Plain Text
Quality Score ≥ 80%  → Normal processing (fix and approve individually)
Quality Score 50-79% → Warning zone (process but flag for vendor notification)
Quality Score < 50%  → REJECT ENTIRE FILE → Export failures back to vendor
When quality score drops below 50%, the cost of fixing record-by-record exceeds the cost of asking the vendor to resend. This is a file-level rejection, not a record-level one.
WHAT HAPPENS WHEN SCORE < 50%
Step 1: Pipeline Detects Bad File
Plain Text
Batch: batch-007 (vendor_V001_20240220.csv)
Records: 500
Quality Score: 38% ← BELOW THRESHOLD

Failures:
├─ 180 records: NULL amount (required field)
├─ 95 records: Invalid date format (MM-DD-YYYY instead of YYYY-MM-DD)
├─ 45 records: Duplicate vendor_id + transaction_date
├─ 12 records: Amount negative (should be positive)
└─ Total: 332 failed / 500 = 33.6% pass rate
Step 2: System Decision — File-Level Rejection
The system does NOT try to fix 332 records individually. Instead:
Plain Text
Decision: FILE_REJECTED
Reason: Quality score 38% below threshold 50%
Action: Generate Vendor Feedback Report
Status: Entire batch moved to ERROR_LOG with status VENDOR_RETURN
Step 3: Generate Vendor Export
This is the key part — what do we send back to the vendor?


AI-Generated Vendor Communication:

"Dear Acme Financial Services,

Your file vendor_V001_20240220.csv submitted on Feb 20 has been rejected 
with a quality score of 38% (minimum threshold: 50%).

The primary issues are:
1. 180 records (36%) have missing amount values. This appears to be a 
   systematic issue — possibly an export configuration problem on your end.
   In your previous 5 submissions, this field was always populated.

2. 95 records (19%) use MM-DD-YYYY date format instead of the contracted 
   YYYY-MM-DD format. This changed from your last submission — was there 
   a system update?

3. 45 duplicate records detected. These appear to be exact duplicates 
   (same vendor_id + transaction_date + amount).

Please correct these issues and resubmit by Feb 21, 9:00 AM.
Attached: Annotated CSV with error details per row.

CSV Upload
    │
    ↓
Quality Check Engine
    │
    ├─ Score ≥ 50% → Normal processing (record-level fixes)
    │
    └─ Score < 50% → FILE-LEVEL REJECTION
         │
         ├─ 1. Mark entire batch as VENDOR_RETURN in error_log
         ├─ 2. Generate annotated CSV (original data + error columns)
         ├─ 3. Generate summary report (counts, categories, samples)
         ├─ 4. AI writes vendor communication (patterns, history, questions)
         ├─ 5. Store in vendor_feedback table (for tracking)
         ├─ 6. Display in UI with [Export CSV] [Export Report] [Copy Email]
         └─ 7. Audit log: FILE_REJECTED, score=38%, reason=BELOW_THRESHOLD