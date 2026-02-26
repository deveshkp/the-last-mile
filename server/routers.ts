import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, protectedProcedure, router } from "./_core/trpc";
import { z } from "zod";
import {
  getAllBatches,
  getBatchByBatchId,
  getQualityChecksByBatch,
  getQualityChecksSummary,
  getAdjustmentsByBatch,
  getPendingAdjustments,
  approveAdjustmentById,
  rejectAdjustmentById,
  batchApproveAdjustments,
  overrideAdjustmentValue,
  getRecordAdjustmentsByBatch,
  getFinalDataByBatch,
  getAllFinalData,
  getErrorLogByBatch,
  getAllErrors,
  getAuditLogs,
  getAuditLogsEnhanced,
  getSchemaVersions,
  getActiveSchemaVersion,
  createSchemaVersion,
  getVendorFeedbackByBatch,
  getAllVendorFeedback,
  getDashboardStats,
} from "./db";
import { processCSVUpload } from "./processing/pipeline";
import { getActiveContract } from "./processing/pipeline";
import { parseSchemaContract } from "./processing/csv-processor";
import { invokeLLM } from "./_core/llm";

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query((opts) => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),

  // ─── Dashboard ───────────────────────────────────────────────────
  dashboard: router({
    stats: protectedProcedure.query(async () => {
      return getDashboardStats();
    }),
  }),

  // ─── Batch Operations ────────────────────────────────────────────
  batch: router({
    list: protectedProcedure.query(async () => {
      return getAllBatches();
    }),
    get: protectedProcedure
      .input(z.object({ batchId: z.string() }))
      .query(async ({ input }) => {
        return getBatchByBatchId(input.batchId);
      }),
    upload: protectedProcedure
      .input(
        z.object({
          csvContent: z.string(),
          fileName: z.string(),
          vendorId: z.string().default("V001"),
        })
      )
      .mutation(async ({ input, ctx }) => {
        const result = await processCSVUpload(
          input.csvContent,
          input.fileName,
          input.vendorId,
          ctx.user?.name || "User"
        );
        return result;
      }),
  }),

  // ─── Quality Checks ─────────────────────────────────────────────
  quality: router({
    byBatch: protectedProcedure
      .input(z.object({ batchId: z.string() }))
      .query(async ({ input }) => {
        return getQualityChecksByBatch(input.batchId);
      }),
    summary: protectedProcedure
      .input(z.object({ batchId: z.string() }))
      .query(async ({ input }) => {
        return getQualityChecksSummary(input.batchId);
      }),
  }),

  // ─── Adjustments ────────────────────────────────────────────────
  adjustment: router({
    byBatch: protectedProcedure
      .input(z.object({ batchId: z.string() }))
      .query(async ({ input }) => {
        return getAdjustmentsByBatch(input.batchId);
      }),
    pending: protectedProcedure
      .input(z.object({ batchId: z.string().optional() }).optional())
      .query(async ({ input }) => {
        return getPendingAdjustments(input?.batchId);
      }),
    approve: protectedProcedure
      .input(z.object({ adjustmentId: z.number(), notes: z.string().optional() }))
      .mutation(async ({ input, ctx }) => {
        return approveAdjustmentById(input.adjustmentId, ctx.user!.id, input.notes);
      }),
    reject: protectedProcedure
      .input(z.object({ adjustmentId: z.number(), reason: z.string() }))
      .mutation(async ({ input, ctx }) => {
        return rejectAdjustmentById(input.adjustmentId, ctx.user!.id, input.reason);
      }),
    batchApprove: protectedProcedure
      .input(z.object({ adjustmentIds: z.array(z.number()), notes: z.string().optional() }))
      .mutation(async ({ input, ctx }) => {
        await batchApproveAdjustments(input.adjustmentIds, ctx.user!.id, input.notes);
        return { success: true };
      }),
    override: protectedProcedure
      .input(z.object({ adjustmentId: z.number(), newValue: z.string() }))
      .mutation(async ({ input, ctx }) => {
        return overrideAdjustmentValue(input.adjustmentId, input.newValue, ctx.user!.id);
      }),
    // Record-wise: group adjustments by raw_data row
    byBatchRecordWise: protectedProcedure
      .input(z.object({ batchId: z.string() }))
      .query(async ({ input }) => {
        return getRecordAdjustmentsByBatch(input.batchId);
      }),
    // Approve all adjustments for a single record
    approveRecord: protectedProcedure
      .input(z.object({ rawDataId: z.number(), notes: z.string().optional() }))
      .mutation(async ({ input, ctx }) => {
        const adjs = await getPendingAdjustments();
        const recordAdjs = adjs.filter((a) => a.rawDataId === input.rawDataId && a.status === "PENDING");
        for (const adj of recordAdjs) {
          await approveAdjustmentById(adj.id, ctx.user!.id, input.notes);
        }
        return { approved: recordAdjs.length };
      }),
    // Reject all adjustments for a single record
    rejectRecord: protectedProcedure
      .input(z.object({ rawDataId: z.number(), reason: z.string() }))
      .mutation(async ({ input, ctx }) => {
        const adjs = await getPendingAdjustments();
        const recordAdjs = adjs.filter((a) => a.rawDataId === input.rawDataId && a.status === "PENDING");
        for (const adj of recordAdjs) {
          await rejectAdjustmentById(adj.id, ctx.user!.id, input.reason);
        }
        return { rejected: recordAdjs.length };
      }),
    // Test endpoint: manually trigger routing for a record
    testRoute: protectedProcedure
      .input(z.object({ rawDataId: z.number() }))
      .mutation(async ({ input }) => {
        const { testRouteRecord } = await import("./db");
        return testRouteRecord(input.rawDataId);
      }),
  }),

  // ─── Final Data ─────────────────────────────────────────────────
  finalData: router({
    byBatch: protectedProcedure
      .input(z.object({ batchId: z.string() }))
      .query(async ({ input }) => {
        return getFinalDataByBatch(input.batchId);
      }),
    all: protectedProcedure.query(async () => {
      return getAllFinalData();
    }),
  }),

  // ─── Error Log ──────────────────────────────────────────────────
  errors: router({
    byBatch: protectedProcedure
      .input(z.object({ batchId: z.string() }))
      .query(async ({ input }) => {
        return getErrorLogByBatch(input.batchId);
      }),
    all: protectedProcedure.query(async () => {
      return getAllErrors();
    }),
  }),

  // ─── Audit Trail ────────────────────────────────────────────────
  audit: router({
    list: protectedProcedure
      .input(
        z
          .object({
            batchId: z.string().optional(),
            vendorId: z.string().optional(),
            eventType: z.string().optional(),
            limit: z.number().optional(),
          })
          .optional()
      )
      .query(async ({ input }) => {
        return getAuditLogsEnhanced(input || undefined);
      }),
    query: protectedProcedure
      .input(z.object({ question: z.string() }))
      .mutation(async ({ input }) => {
        // AI-powered natural language audit query
        const logs = await getAuditLogs({ limit: 100 });
        const logsContext = logs
          .slice(0, 50)
          .map(
            (l) =>
              `[${l.createdAt}] ${l.eventType} | ${l.entityType} | batch:${l.batchId} | ${l.severity} | ${l.actionSource} | field:${l.fieldName || "N/A"} | old:${l.oldValue || "N/A"} → new:${l.newValue || "N/A"}`
          )
          .join("\n");

        const response = await invokeLLM({
          messages: [
            {
              role: "system",
              content: `You are a data quality audit assistant. Answer questions about the audit trail. Be concise and specific. Format your response in markdown. Here are the recent audit events:\n\n${logsContext}`,
            },
            { role: "user", content: input.question },
          ],
        });

        return {
          answer: response.choices[0]?.message?.content || "No answer available",
        };
      }),
  }),

  // ─── Schema Management ──────────────────────────────────────────
  schema: router({
    versions: protectedProcedure
      .input(z.object({ vendorId: z.string().optional() }).optional())
      .query(async ({ input }) => {
        return getSchemaVersions(input?.vendorId);
      }),
    active: protectedProcedure
      .input(z.object({ vendorId: z.string() }))
      .query(async ({ input }) => {
        return getActiveSchemaVersion(input.vendorId);
      }),
    create: protectedProcedure
      .input(
        z.object({
          vendorId: z.string(),
          yamlContent: z.string(),
          changeReason: z.string(),
        })
      )
      .mutation(async ({ input }) => {
        const parsed = parseSchemaContract(input.yamlContent);
        return createSchemaVersion(
          input.vendorId,
          input.yamlContent,
          parsed.schema.fields,
          parsed.qualityRules,
          input.changeReason
        );
      }),
  }),

  // ─── Vendor Feedback ────────────────────────────────────────────
  feedback: router({
    byBatch: protectedProcedure
      .input(z.object({ batchId: z.string() }))
      .query(async ({ input }) => {
        return getVendorFeedbackByBatch(input.batchId);
      }),
    all: protectedProcedure.query(async () => {
      return getAllVendorFeedback();
    }),
    generateNarrative: protectedProcedure
      .input(z.object({ batchId: z.string() }))
      .mutation(async ({ input }) => {
        const feedback = await getVendorFeedbackByBatch(input.batchId);
        const batch = await getBatchByBatchId(input.batchId);
        if (!feedback || !batch) throw new Error("Batch or feedback not found");

        const response = await invokeLLM({
          messages: [
            {
              role: "system",
              content:
                "You are a professional data quality analyst. Write a concise vendor communication email about data quality issues found in their latest file submission. Be professional, specific about issues, and include actionable next steps. Format in markdown.",
            },
            {
              role: "user",
              content: `File: ${batch.fileName}\nQuality Score: ${feedback.qualityScore}%\nTotal Records: ${feedback.totalRecords}\nFailed Records: ${feedback.failedRecords}\nFailure Summary: ${JSON.stringify(feedback.failureSummary)}`,
            },
          ],
        });

        const rawContent = response.choices[0]?.message?.content;
        const narrative = typeof rawContent === "string" ? rawContent : "";

        // Update feedback with narrative
        const { getDb: getDbFn } = await import("./db");
        const dbInst = await getDbFn();
        if (dbInst) {
          const { vendorFeedback: vf } = await import("../drizzle/schema");
          const { eq } = await import("drizzle-orm");
          await dbInst
            .update(vf)
            .set({ aiNarrative: narrative })
            .where(eq(vf.batchId, input.batchId));
        }

        return { narrative };
      }),
  }),

  // ─── AI Copilot ─────────────────────────────────────────────────
  ai: router({
    analyzeSchema: protectedProcedure
      .input(z.object({ vendorId: z.string(), batchId: z.string() }))
      .mutation(async ({ input }) => {
        const { contract } = await getActiveContract(input.vendorId);
        const checks = await getQualityChecksSummary(input.batchId);
        const batch = await getBatchByBatchId(input.batchId);

        const response = await invokeLLM({
          messages: [
            {
              role: "system",
              content:
                "You are an AI data contract negotiator. Analyze the quality check results and suggest schema contract changes. Output a YAML diff showing proposed changes, impact analysis, and a Jira ticket summary. Be specific and actionable.",
            },
            {
              role: "user",
              content: `Vendor: ${input.vendorId}\nBatch: ${input.batchId}\nFile: ${batch?.fileName}\nQuality Score: ${batch?.qualityScoreAvg}%\nCurrent Schema Fields: ${contract.schema.fields.map((f) => f.name).join(", ")}\n\nQuality Check Summary:\n${JSON.stringify(checks, null, 2)}`,
            },
          ],
        });

        return {
          analysis: response.choices[0]?.message?.content || "Analysis unavailable",
        };
      }),
    suggestFix: protectedProcedure
      .input(
        z.object({
          adjustmentId: z.number(),
          fieldName: z.string(),
          originalValue: z.string().nullable(),
          ruleName: z.string(),
          context: z.string().optional(),
        })
      )
      .mutation(async ({ input }) => {
        const response = await invokeLLM({
          messages: [
            {
              role: "system",
              content:
                "You are a data quality AI assistant. Suggest the best correction for this data quality issue. Be concise. Return JSON with: { suggestedValue: string, confidence: number, reasoning: string }",
            },
            {
              role: "user",
              content: `Field: ${input.fieldName}\nOriginal Value: ${input.originalValue}\nRule Violated: ${input.ruleName}\nAdditional Context: ${input.context || "none"}`,
            },
          ],
          response_format: {
            type: "json_schema",
            json_schema: {
              name: "fix_suggestion",
              strict: true,
              schema: {
                type: "object",
                properties: {
                  suggestedValue: { type: "string" },
                  confidence: { type: "number" },
                  reasoning: { type: "string" },
                },
                required: ["suggestedValue", "confidence", "reasoning"],
                additionalProperties: false,
              },
            },
          },
        });

        const content = response.choices[0]?.message?.content;
        try {
          return JSON.parse(content as string);
        } catch {
          return {
            suggestedValue: "",
            confidence: 0,
            reasoning: content || "Could not generate suggestion",
          };
        }
      }),
    chat: protectedProcedure
      .input(z.object({ message: z.string() }))
      .mutation(async ({ input }) => {
        const response = await invokeLLM({
          messages: [
            {
              role: "user",
              content: input.message,
            },
          ],
        });

        return response.choices[0]?.message?.content || "No response from AI";
      }),
  }),
});

export type AppRouter = typeof appRouter;
