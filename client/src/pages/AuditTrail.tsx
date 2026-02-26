import { trpc } from "@/lib/trpc";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  ClipboardList,
  Search,
  Sparkles,
  Loader2,
  Upload,
  ShieldCheck,
  SlidersHorizontal,
  FileCode2,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Info,
  ArrowRight,
  Hash,
  ChevronDown,
  ChevronRight,
  Database,
} from "lucide-react";
import { useState, useMemo } from "react";
import { toast } from "sonner";
import { Streamdown } from "streamdown";

const EVENT_ICONS: Record<string, React.ReactNode> = {
  CSV_UPLOADED: <Upload className="h-3.5 w-3.5 text-blue-500" />,
  SCHEMA_CHANGE_DETECTED: <FileCode2 className="h-3.5 w-3.5 text-amber-500" />,
  ADJUSTMENT_CREATED: <SlidersHorizontal className="h-3.5 w-3.5 text-purple-500" />,
  ADJUSTMENT_APPLIED: <CheckCircle2 className="h-3.5 w-3.5 text-green-500" />,
  ADJUSTMENT_APPROVED: <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />,
  ADJUSTMENT_REJECTED: <XCircle className="h-3.5 w-3.5 text-red-500" />,
  MANUAL_OVERRIDE: <SlidersHorizontal className="h-3.5 w-3.5 text-blue-500" />,
  RECORD_TO_FINAL: <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />,
  RECORD_REJECTED: <XCircle className="h-3.5 w-3.5 text-red-500" />,
  FILE_REJECTED: <AlertTriangle className="h-3.5 w-3.5 text-red-500" />,
  QUALITY_CHECK_COMPLETE: <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />,
  BATCH_PROCESSING_START: <Database className="h-3.5 w-3.5 text-blue-500" />,
};

const SEVERITY_COLORS: Record<string, string> = {
  INFO: "bg-blue-100 text-blue-700 border-blue-200",
  WARNING: "bg-amber-100 text-amber-700 border-amber-200",
  ERROR: "bg-red-100 text-red-700 border-red-200",
  CRITICAL: "bg-red-200 text-red-800 border-red-300",
};

export default function AuditTrail() {
  const [filterBatch, setFilterBatch] = useState<string>("all");
  const [filterEvent, setFilterEvent] = useState<string>("all");
  const [searchText, setSearchText] = useState("");
  const [aiQuestion, setAiQuestion] = useState("");
  const [aiAnswer, setAiAnswer] = useState("");
  const [expandedLogs, setExpandedLogs] = useState<Set<number>>(new Set());

  const { data: batchList } = trpc.batch.list.useQuery();
  const { data: logs, isLoading } = trpc.audit.list.useQuery(
    {
      batchId: filterBatch !== "all" ? filterBatch : undefined,
      eventType: filterEvent !== "all" ? filterEvent : undefined,
      limit: 200,
    }
  );

  const aiQueryMutation = trpc.audit.query.useMutation({
    onSuccess: (data) => {
      setAiAnswer(typeof data.answer === "string" ? data.answer : "");
    },
    onError: (err) => {
      toast.error(`AI query failed: ${err.message}`);
    },
  });

  const filtered = useMemo(() => {
    if (!logs) return [];
    if (!searchText) return logs;
    const lower = searchText.toLowerCase();
    return logs.filter(
      (l) =>
        l.eventType.toLowerCase().includes(lower) ||
        l.entityType.toLowerCase().includes(lower) ||
        (l.fieldName && l.fieldName.toLowerCase().includes(lower)) ||
        (l.batchId && l.batchId.toLowerCase().includes(lower)) ||
        (l.actionSource && l.actionSource.toLowerCase().includes(lower)) ||
        (l.rowNumber !== null && `row ${l.rowNumber}`.includes(lower))
    );
  }, [logs, searchText]);

  const eventTypes = useMemo(() => {
    if (!logs) return [];
    return Array.from(new Set(logs.map((l) => l.eventType)));
  }, [logs]);

  const toggleExpand = (logId: number) => {
    const next = new Set(expandedLogs);
    if (next.has(logId)) next.delete(logId);
    else next.add(logId);
    setExpandedLogs(next);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Audit Trail</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Complete event log with row-level detail and natural language search
        </p>
      </div>

      {/* AI Query */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-medium flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            Ask the Audit Trail
          </CardTitle>
          <CardDescription>
            Query audit events using natural language
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex gap-2">
            <Input
              placeholder="e.g. What adjustments were auto-approved today?"
              value={aiQuestion}
              onChange={(e) => setAiQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && aiQuestion.trim()) {
                  aiQueryMutation.mutate({ question: aiQuestion });
                }
              }}
              className="flex-1"
            />
            <Button
              onClick={() => {
                if (aiQuestion.trim()) {
                  aiQueryMutation.mutate({ question: aiQuestion });
                }
              }}
              disabled={aiQueryMutation.isPending || !aiQuestion.trim()}
              className="gap-1"
            >
              {aiQueryMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Search className="h-4 w-4" />
              )}
              Ask
            </Button>
          </div>
          {aiAnswer && (
            <div className="mt-4 p-4 bg-muted/50 rounded-lg border text-sm prose prose-sm max-w-none">
              <Streamdown>{aiAnswer}</Streamdown>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <Select value={filterBatch} onValueChange={setFilterBatch}>
          <SelectTrigger className="w-[240px]">
            <SelectValue placeholder="All Batches" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Batches</SelectItem>
            {batchList?.map((b) => (
              <SelectItem key={b.batchId} value={b.batchId}>
                {b.fileName.slice(0, 20)} ({b.batchId.slice(0, 12)})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={filterEvent} onValueChange={setFilterEvent}>
          <SelectTrigger className="w-[200px]">
            <SelectValue placeholder="All Events" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Events</SelectItem>
            {eventTypes.map((et) => (
              <SelectItem key={et} value={et}>
                {et}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="relative flex-1 max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search events, row numbers..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            className="pl-9"
          />
        </div>
      </div>

      {/* Timeline */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-medium">
            Event Timeline ({filtered.length} events)
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground">
              <ClipboardList className="h-10 w-10 mx-auto mb-3 opacity-40" />
              <p className="text-sm">No audit events found</p>
            </div>
          ) : (
            <div className="space-y-1">
              {filtered.map((log) => {
                const hasRowData = log.rowData && typeof log.rowData === "object";
                const isExpanded = expandedLogs.has(log.id);

                return (
                  <div key={log.id} className="rounded-lg border-b border-border/50 last:border-0">
                    <div
                      className={`flex items-start gap-3 p-3 hover:bg-muted/50 transition-colors ${
                        hasRowData ? "cursor-pointer" : ""
                      }`}
                      onClick={() => hasRowData && toggleExpand(log.id)}
                    >
                      <div className="mt-0.5 shrink-0">
                        {EVENT_ICONS[log.eventType] || (
                          <Info className="h-3.5 w-3.5 text-muted-foreground" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-medium">
                            {log.eventType}
                          </span>
                          <Badge
                            variant="outline"
                            className={`text-[9px] ${SEVERITY_COLORS[log.severity] || ""}`}
                          >
                            {log.severity}
                          </Badge>
                          <Badge variant="outline" className="text-[9px]">
                            {log.entityType}
                          </Badge>
                          <Badge variant="outline" className="text-[9px]">
                            {log.actionSource}
                          </Badge>
                          {/* Row Number Badge */}
                          {log.rowNumber !== null && log.rowNumber !== undefined && (
                            <Badge variant="outline" className="text-[9px] font-mono gap-0.5 bg-slate-100 text-slate-700 border-slate-200">
                              <Hash className="h-2.5 w-2.5" />
                              Row {log.rowNumber}
                            </Badge>
                          )}
                          {/* Expandable indicator */}
                          {hasRowData && (
                            <span className="text-[9px] text-muted-foreground flex items-center gap-0.5">
                              {isExpanded ? (
                                <ChevronDown className="h-3 w-3" />
                              ) : (
                                <ChevronRight className="h-3 w-3" />
                              )}
                              View Record
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
                          {log.batchId && (
                            <span className="font-mono">{log.batchId.slice(0, 18)}</span>
                          )}
                          {log.fieldName && (
                            <>
                              <span>|</span>
                              <span className="font-mono">{log.fieldName}</span>
                            </>
                          )}
                          {log.oldValue && log.newValue && (
                            <>
                              <span>|</span>
                              <span className="text-red-500 line-through">
                                {log.oldValue.slice(0, 20)}
                              </span>
                              <ArrowRight className="h-3 w-3" />
                              <span className="text-emerald-500">
                                {log.newValue.slice(0, 20)}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="text-[10px] text-muted-foreground shrink-0 text-right">
                        <div>{new Date(log.createdAt).toLocaleDateString()}</div>
                        <div>{new Date(log.createdAt).toLocaleTimeString()}</div>
                      </div>
                    </div>

                    {/* Expanded Row Data */}
                    {hasRowData && isExpanded && (
                      <div className="px-4 pb-3">
                        <div className="rounded-md border overflow-x-auto bg-muted/30">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="bg-muted/50">
                                {Object.keys(log.rowData as Record<string, any>).map((key) => (
                                  <th
                                    key={key}
                                    className={`px-3 py-1.5 text-left font-medium text-muted-foreground whitespace-nowrap ${
                                      log.fieldName && key.toUpperCase() === log.fieldName.toUpperCase()
                                        ? "bg-amber-100 text-amber-700"
                                        : ""
                                    }`}
                                  >
                                    {key}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              <tr>
                                {Object.entries(log.rowData as Record<string, any>).map(([key, val]) => (
                                  <td
                                    key={key}
                                    className={`px-3 py-1.5 font-mono whitespace-nowrap ${
                                      log.fieldName && key.toUpperCase() === log.fieldName.toUpperCase()
                                        ? "bg-amber-50 text-amber-700 font-semibold"
                                        : "text-foreground"
                                    }`}
                                  >
                                    {String(val) || "—"}
                                  </td>
                                ))}
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
