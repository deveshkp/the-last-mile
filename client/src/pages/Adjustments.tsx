import { trpc } from "@/lib/trpc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  SlidersHorizontal,
  CheckCircle2,
  XCircle,
  Clock,
  Sparkles,
  ThumbsUp,
  ThumbsDown,
  Edit3,
  Loader2,
  ChevronDown,
  ChevronRight,
  FileText,
  AlertTriangle,
  Hash,
} from "lucide-react";
import { useState, useMemo } from "react";
import { toast } from "sonner";

const STATUS_BADGE: Record<string, string> = {
  PENDING: "bg-amber-100 text-amber-700 border-amber-200",
  AUTO_APPROVED: "bg-emerald-100 text-emerald-700 border-emerald-200",
  MANUALLY_APPROVED: "bg-blue-100 text-blue-700 border-blue-200",
  REJECTED: "bg-red-100 text-red-700 border-red-200",
};

const SEVERITY_COLORS: Record<string, string> = {
  HIGH: "bg-red-100 text-red-700 border-red-200",
  MEDIUM: "bg-amber-100 text-amber-700 border-amber-200",
  LOW: "bg-blue-100 text-blue-700 border-blue-200",
};

export default function Adjustments() {
  const [selectedBatch, setSelectedBatch] = useState<string>("");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [selectedRecords, setSelectedRecords] = useState<Set<number>>(new Set());
  const [expandedRecords, setExpandedRecords] = useState<Set<number>>(new Set());
  const [rejectDialog, setRejectDialog] = useState<{ rawDataId: number; rowNumber: number } | null>(null);
  const [overrideDialog, setOverrideDialog] = useState<{
    adjustmentId: number;
    field: string;
    original: string | null;
  } | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [overrideValue, setOverrideValue] = useState("");

  const utils = trpc.useUtils();
  const { data: batchList } = trpc.batch.list.useQuery();
  const { data: recordGroups, isLoading } = trpc.adjustment.byBatchRecordWise.useQuery(
    { batchId: selectedBatch },
    { enabled: !!selectedBatch }
  );

  const approveRecordMutation = trpc.adjustment.approveRecord.useMutation({
    onSuccess: (data) => {
      utils.adjustment.byBatchRecordWise.invalidate();
      utils.dashboard.stats.invalidate();
      toast.success(`Record approved (${data.approved} adjustments resolved)`);
    },
  });

  const rejectRecordMutation = trpc.adjustment.rejectRecord.useMutation({
    onSuccess: (data) => {
      utils.adjustment.byBatchRecordWise.invalidate();
      utils.dashboard.stats.invalidate();
      setRejectDialog(null);
      setRejectReason("");
      toast.success(`Record rejected (${data.rejected} adjustments)`);
    },
  });

  const overrideMutation = trpc.adjustment.override.useMutation({
    onSuccess: () => {
      utils.adjustment.byBatchRecordWise.invalidate();
      utils.dashboard.stats.invalidate();
      setOverrideDialog(null);
      setOverrideValue("");
      toast.success("Value overridden and approved");
    },
  });

  const batchApproveRecordsMutation = trpc.adjustment.batchApprove.useMutation({
    onSuccess: () => {
      utils.adjustment.byBatchRecordWise.invalidate();
      utils.dashboard.stats.invalidate();
      setSelectedRecords(new Set());
      toast.success("Batch approval complete");
    },
  });

  // Filter records by status
  const filtered = useMemo(() => {
    if (!recordGroups) return [];
    if (filterStatus === "all") return recordGroups;
    return recordGroups.filter((r) => {
      const statuses = r.adjustments.map((a: any) => a.status);
      if (filterStatus === "PENDING") return statuses.includes("PENDING");
      if (filterStatus === "AUTO_APPROVED") return statuses.every((s: string) => s === "AUTO_APPROVED");
      if (filterStatus === "MANUALLY_APPROVED") return statuses.some((s: string) => s === "MANUALLY_APPROVED");
      if (filterStatus === "REJECTED") return statuses.some((s: string) => s === "REJECTED");
      return true;
    });
  }, [recordGroups, filterStatus]);

  // Stats
  const totalRecords = recordGroups?.length || 0;
  const pendingRecords = recordGroups?.filter((r) =>
    r.adjustments.some((a: any) => a.status === "PENDING")
  ).length || 0;
  const approvedRecords = recordGroups?.filter((r) =>
    r.adjustments.every((a: any) => a.status === "AUTO_APPROVED" || a.status === "MANUALLY_APPROVED")
  ).length || 0;
  const rejectedRecords = recordGroups?.filter((r) =>
    r.adjustments.some((a: any) => a.status === "REJECTED")
  ).length || 0;

  const toggleExpand = (rawDataId: number) => {
    const next = new Set(expandedRecords);
    if (next.has(rawDataId)) next.delete(rawDataId);
    else next.add(rawDataId);
    setExpandedRecords(next);
  };

  const toggleSelectRecord = (rawDataId: number) => {
    const next = new Set(selectedRecords);
    if (next.has(rawDataId)) next.delete(rawDataId);
    else next.add(rawDataId);
    setSelectedRecords(next);
  };

  const selectAllPending = () => {
    const pendingIds = (recordGroups || [])
      .filter((r) => r.adjustments.some((a: any) => a.status === "PENDING"))
      .map((r) => r.rawDataId);
    setSelectedRecords(new Set(pendingIds));
  };

  const handleBatchApprove = () => {
    // Collect all pending adjustment IDs from selected records
    const adjIds: number[] = [];
    for (const r of recordGroups || []) {
      if (selectedRecords.has(r.rawDataId)) {
        for (const a of r.adjustments) {
          if (a.status === "PENDING") adjIds.push(a.id);
        }
      }
    }
    if (adjIds.length > 0) {
      batchApproveRecordsMutation.mutate({ adjustmentIds: adjIds });
    }
  };

  const getRecordStatus = (adjs: any[]) => {
    if (adjs.some((a: any) => a.status === "REJECTED")) return "REJECTED";
    if (adjs.some((a: any) => a.status === "PENDING")) return "PENDING";
    if (adjs.every((a: any) => a.status === "AUTO_APPROVED")) return "AUTO_APPROVED";
    return "MANUALLY_APPROVED";
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Adjustments</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Review records with data quality issues — approve, reject, or override per record
        </p>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-3">
        <Select
          value={selectedBatch}
          onValueChange={(v) => {
            setSelectedBatch(v);
            setSelectedRecords(new Set());
            setExpandedRecords(new Set());
          }}
        >
          <SelectTrigger className="w-[280px]">
            <SelectValue placeholder="Select a batch..." />
          </SelectTrigger>
          <SelectContent>
            {batchList?.map((b) => (
              <SelectItem key={b.batchId} value={b.batchId}>
                {b.fileName} ({b.batchId.slice(0, 16)})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {selectedBatch && (
          <>
            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger className="w-[160px]">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="PENDING">Pending</SelectItem>
                <SelectItem value="AUTO_APPROVED">Auto Approved</SelectItem>
                <SelectItem value="MANUALLY_APPROVED">Manually Approved</SelectItem>
                <SelectItem value="REJECTED">Rejected</SelectItem>
              </SelectContent>
            </Select>

            {pendingRecords > 0 && (
              <div className="flex items-center gap-2 ml-auto">
                <Button variant="outline" size="sm" onClick={selectAllPending}>
                  Select All Pending ({pendingRecords})
                </Button>
                {selectedRecords.size > 0 && (
                  <Button
                    size="sm"
                    className="gap-1"
                    onClick={handleBatchApprove}
                    disabled={batchApproveRecordsMutation.isPending}
                  >
                    {batchApproveRecordsMutation.isPending ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <ThumbsUp className="h-3 w-3" />
                    )}
                    Approve Selected ({selectedRecords.size})
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {!selectedBatch ? (
        <Card>
          <CardContent className="py-16 text-center text-muted-foreground">
            <SlidersHorizontal className="h-10 w-10 mx-auto mb-3 opacity-40" />
            <p className="text-sm">Select a batch to review record adjustments</p>
          </CardContent>
        </Card>
      ) : isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      ) : (
        <>
          {/* Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Card>
              <CardContent className="pt-5 pb-4">
                <div className="flex items-center gap-2 text-sm text-muted-foreground mb-1">
                  <FileText className="h-4 w-4" /> Total Records
                </div>
                <p className="text-xl font-bold">{totalRecords}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-5 pb-4">
                <div className="flex items-center gap-2 text-sm text-amber-600 mb-1">
                  <Clock className="h-4 w-4" /> Pending Review
                </div>
                <p className="text-xl font-bold text-amber-600">{pendingRecords}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-5 pb-4">
                <div className="flex items-center gap-2 text-sm text-emerald-600 mb-1">
                  <CheckCircle2 className="h-4 w-4" /> Approved
                </div>
                <p className="text-xl font-bold text-emerald-600">{approvedRecords}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-5 pb-4">
                <div className="flex items-center gap-2 text-sm text-red-600 mb-1">
                  <XCircle className="h-4 w-4" /> Rejected
                </div>
                <p className="text-xl font-bold text-red-600">{rejectedRecords}</p>
              </CardContent>
            </Card>
          </div>

          {/* Record Cards */}
          {filtered.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center text-muted-foreground">
                <p className="text-sm">No records match the current filters</p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {filtered.map((record) => {
                const recordStatus = getRecordStatus(record.adjustments);
                const hasPending = record.adjustments.some((a: any) => a.status === "PENDING");
                const isExpanded = expandedRecords.has(record.rawDataId);
                const rawJson = record.rawJson as Record<string, any>;
                const fieldKeys = Object.keys(rawJson);

                return (
                  <Card key={record.rawDataId} className="overflow-hidden">
                    {/* Record Header */}
                    <div
                      className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-muted/30 transition-colors"
                      onClick={() => toggleExpand(record.rawDataId)}
                    >
                      {hasPending && (
                        <div onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            checked={selectedRecords.has(record.rawDataId)}
                            onCheckedChange={() => toggleSelectRecord(record.rawDataId)}
                          />
                        </div>
                      )}

                      <div className="shrink-0">
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4 text-muted-foreground" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-muted-foreground" />
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="font-mono text-xs gap-1">
                          <Hash className="h-3 w-3" />
                          Row {record.rowNumber}
                        </Badge>
                        <Badge variant="outline" className={`text-[10px] ${STATUS_BADGE[recordStatus] || ""}`}>
                          {recordStatus}
                        </Badge>
                        <Badge variant="outline" className="text-[10px]">
                          {record.adjustments.length} issue{record.adjustments.length !== 1 ? "s" : ""}
                        </Badge>
                        {record.qualityScore && (
                          <span className={`text-xs font-medium ${
                            Number(record.qualityScore) >= 90 ? "text-emerald-600" :
                            Number(record.qualityScore) >= 70 ? "text-amber-600" : "text-red-600"
                          }`}>
                            Score: {Number(record.qualityScore).toFixed(1)}%
                          </span>
                        )}
                      </div>

                      <div className="ml-auto flex items-center gap-2 text-xs text-muted-foreground font-mono">
                        {rawJson.CUSIP || rawJson.cusip || "—"}
                        <span className="text-muted-foreground/50">|</span>
                        {rawJson.PORTFOLIO || rawJson.portfolio || "—"}
                      </div>

                      {/* Record-level actions */}
                      {hasPending && (
                        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50"
                                onClick={() =>
                                  approveRecordMutation.mutate({ rawDataId: record.rawDataId })
                                }
                                disabled={approveRecordMutation.isPending}
                              >
                                {approveRecordMutation.isPending ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <ThumbsUp className="h-3.5 w-3.5" />
                                )}
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Approve all adjustments for this record</TooltipContent>
                          </Tooltip>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-red-600 hover:text-red-700 hover:bg-red-50"
                                onClick={() =>
                                  setRejectDialog({ rawDataId: record.rawDataId, rowNumber: record.rowNumber })
                                }
                              >
                                <ThumbsDown className="h-3.5 w-3.5" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Reject this record</TooltipContent>
                          </Tooltip>
                        </div>
                      )}
                    </div>

                    {/* Expanded: Full Record Data + Adjustments */}
                    <Collapsible open={isExpanded}>
                      <CollapsibleContent>
                        <div className="border-t px-4 py-4 space-y-4">
                          {/* Full Record Data Table */}
                          <div>
                            <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                              Full Record Data
                            </h4>
                            <div className="rounded-md border overflow-x-auto">
                              <table className="w-full text-xs">
                                <thead>
                                  <tr className="bg-muted/50">
                                    {fieldKeys.map((key) => (
                                      <th key={key} className="px-3 py-2 text-left font-medium text-muted-foreground whitespace-nowrap">
                                        {key}
                                      </th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  <tr>
                                    {fieldKeys.map((key) => {
                                      const hasIssue = record.adjustments.some(
                                        (a: any) => a.fieldName.toUpperCase() === key.toUpperCase()
                                      );
                                      return (
                                        <td
                                          key={key}
                                          className={`px-3 py-2 font-mono whitespace-nowrap ${
                                            hasIssue
                                              ? "bg-red-50 text-red-700 font-semibold"
                                              : "text-foreground"
                                          }`}
                                        >
                                          {rawJson[key] || "—"}
                                          {hasIssue && (
                                            <AlertTriangle className="inline h-3 w-3 ml-1 text-red-500" />
                                          )}
                                        </td>
                                      );
                                    })}
                                  </tr>
                                </tbody>
                              </table>
                            </div>
                          </div>

                          {/* Adjustments for this record */}
                          <div>
                            <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                              Quality Issues ({record.adjustments.length})
                            </h4>
                            <div className="space-y-2">
                              {record.adjustments.map((adj: any) => (
                                <div
                                  key={adj.id}
                                  className="flex items-center gap-3 p-3 rounded-lg border bg-card"
                                >
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="font-mono text-xs font-semibold">
                                        {adj.fieldName}
                                      </span>
                                      <Badge variant="outline" className="text-[10px]">
                                        {adj.adjustmentType}
                                      </Badge>
                                      <Badge
                                        variant="outline"
                                        className={`text-[10px] ${SEVERITY_COLORS[adj.severity] || ""}`}
                                      >
                                        {adj.severity}
                                      </Badge>
                                      <Badge
                                        variant="outline"
                                        className={`text-[10px] ${STATUS_BADGE[adj.status] || ""}`}
                                      >
                                        {adj.status}
                                      </Badge>
                                      {adj.ruleViolated && (
                                        <span className="text-[10px] text-muted-foreground">
                                          Rule: {adj.ruleViolated}
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-3 mt-1.5 text-xs">
                                      <span className="text-muted-foreground">Original:</span>
                                      <code className="text-red-600 bg-red-50 px-1.5 py-0.5 rounded">
                                        {adj.originalValue || "NULL"}
                                      </code>
                                      {adj.correctedValue && (
                                        <>
                                          <span className="text-muted-foreground">→</span>
                                          <code className="text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded">
                                            {adj.correctedValue}
                                          </code>
                                        </>
                                      )}
                                      {adj.confidence && (
                                        <span className={`font-medium ${
                                          Number(adj.confidence) >= 90 ? "text-emerald-600" :
                                          Number(adj.confidence) >= 70 ? "text-amber-600" : "text-red-600"
                                        }`}>
                                          {Number(adj.confidence)}% confidence
                                        </span>
                                      )}
                                    </div>
                                    {adj.aiReasoning && (
                                      <p className="text-[11px] text-muted-foreground mt-1 italic">
                                        <Sparkles className="inline h-3 w-3 mr-1" />
                                        {adj.aiReasoning}
                                      </p>
                                    )}
                                    {adj.adjustmentType === "SCHEMA_ADAPT" && adj.rescuedCols && (
                                      <div className="mt-2 p-2 bg-blue-50 rounded border border-blue-200">
                                        <p className="text-[11px] font-medium text-blue-800 mb-1">
                                          <FileText className="inline h-3 w-3 mr-1" />
                                          Rescued Extra Columns:
                                        </p>
                                        <div className="space-y-1">
                                          {Object.entries(adj.rescuedCols).map(([col, val]) => (
                                            <div key={col} className="text-[10px] text-blue-700">
                                              <code className="font-mono bg-blue-100 px-1 rounded">
                                                {col}
                                              </code>
                                              : {String(val)}
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    )}
                                  </div>

                                  {/* Per-field override */}
                                  {adj.status === "PENDING" && (
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-7 w-7 text-blue-600 hover:text-blue-700 hover:bg-blue-50 shrink-0"
                                          onClick={() =>
                                            setOverrideDialog({
                                              adjustmentId: adj.id,
                                              field: adj.fieldName,
                                              original: adj.originalValue,
                                            })
                                          }
                                        >
                                          <Edit3 className="h-3.5 w-3.5" />
                                        </Button>
                                      </TooltipTrigger>
                                      <TooltipContent>Override this field value</TooltipContent>
                                    </Tooltip>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      </CollapsibleContent>
                    </Collapsible>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Reject Dialog */}
      <Dialog open={!!rejectDialog} onOpenChange={() => setRejectDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reject Record</DialogTitle>
            <DialogDescription>
              Reject all adjustments for{" "}
              <span className="font-mono font-medium">Row #{rejectDialog?.rowNumber}</span>.
              This will move the record to the error log.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            placeholder="Reason for rejection..."
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            rows={3}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectDialog(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (rejectDialog) {
                  rejectRecordMutation.mutate({
                    rawDataId: rejectDialog.rawDataId,
                    reason: rejectReason || "Rejected by reviewer",
                  });
                }
              }}
              disabled={rejectRecordMutation.isPending}
            >
              {rejectRecordMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin mr-1" />
              ) : null}
              Reject Record
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Override Dialog */}
      <Dialog open={!!overrideDialog} onOpenChange={() => setOverrideDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Manual Override</DialogTitle>
            <DialogDescription>
              Enter the correct value for{" "}
              <span className="font-mono font-medium">{overrideDialog?.field}</span>
              {overrideDialog?.original && (
                <span className="block mt-1 text-xs">
                  Original: <code>{overrideDialog.original}</code>
                </span>
              )}
            </DialogDescription>
          </DialogHeader>
          <Input
            placeholder="Enter corrected value..."
            value={overrideValue}
            onChange={(e) => setOverrideValue(e.target.value)}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOverrideDialog(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (overrideDialog && overrideValue) {
                  overrideMutation.mutate({
                    adjustmentId: overrideDialog.adjustmentId,
                    newValue: overrideValue,
                  });
                }
              }}
              disabled={overrideMutation.isPending || !overrideValue}
            >
              {overrideMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin mr-1" />
              ) : null}
              Override & Approve
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
