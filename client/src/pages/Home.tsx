import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Upload,
  Database,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Clock,
  FileText,
  TrendingUp,
  Loader2,
} from "lucide-react";
import { useState, useRef, useCallback } from "react";
import { toast } from "sonner";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";

const STATUS_COLORS: Record<string, string> = {
  COMPLETED: "bg-emerald-100 text-emerald-700 border-emerald-200",
  PARTIAL: "bg-amber-100 text-amber-700 border-amber-200",
  PROCESSING: "bg-blue-100 text-blue-700 border-blue-200",
  FAILED: "bg-red-100 text-red-700 border-red-200",
  VENDOR_RETURN: "bg-orange-100 text-orange-700 border-orange-200",
  UPLOADED: "bg-slate-100 text-slate-700 border-slate-200",
};

const PIE_COLORS = ["#22c55e", "#ef4444", "#f59e0b", "#6366f1"];

export default function Home() {
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: stats, isLoading: statsLoading } = trpc.dashboard.stats.useQuery();
  const { data: batchList, isLoading: batchesLoading } = trpc.batch.list.useQuery();

  const uploadMutation = trpc.batch.upload.useMutation({
    onSuccess: (result) => {
      utils.dashboard.stats.invalidate();
      utils.batch.list.invalidate();
      setUploadOpen(false);
      if (result.fileRejected) {
        toast.error(
          `File rejected — quality score ${result.qualityScoreAvg.toFixed(1)}% below threshold. ${result.totalRecords} records moved to error log.`
        );
      } else {
        toast.success(
          `Processed ${result.totalRecords} records: ${result.passed} passed, ${result.failed} failed, ${result.pending} pending review.`
        );
      }
    },
    onError: (err) => {
      toast.error(`Upload failed: ${err.message}`);
    },
  });

  const handleFile = useCallback(
    async (file: File) => {
      if (!file.name.endsWith(".csv")) {
        toast.error("Please upload a CSV file");
        return;
      }
      const text = await file.text();
      uploadMutation.mutate({
        csvContent: text,
        fileName: file.name,
        vendorId: "V001",
      });
    },
    [uploadMutation]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const file = e.dataTransfer.files[0];
      if (file) handleFile(file);
    },
    [handleFile]
  );

  // Prepare chart data
  const recentBatches = batchList?.slice(0, 8) || [];
  const barData = recentBatches.map((b) => ({
    name: b.fileName.replace(/\.csv$/i, "").slice(0, 12),
    passed: b.recordsPassed || 0,
    failed: b.recordsFailed || 0,
    pending: b.recordsPending || 0,
  }));

  const pieData = stats
    ? [
        { name: "Passed", value: stats.totalFinalRecords },
        { name: "Failed", value: stats.totalErrors },
        { name: "Pending", value: stats.pendingAdjustments },
      ].filter((d) => d.value > 0)
    : [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Data pipeline health and recent activity
          </p>
        </div>
        <Button onClick={() => setUploadOpen(true)} className="gap-2">
          <Upload className="h-4 w-4" />
          Upload CSV
        </Button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {statsLoading ? (
          Array.from({ length: 5 }).map((_, i) => (
            <Card key={i}>
              <CardContent className="pt-6">
                <Skeleton className="h-4 w-20 mb-2" />
                <Skeleton className="h-8 w-16" />
              </CardContent>
            </Card>
          ))
        ) : (
          <>
            <Card>
              <CardContent className="pt-6">
                <div className="flex items-center gap-2 text-muted-foreground text-sm mb-1">
                  <Database className="h-4 w-4" />
                  Total Batches
                </div>
                <p className="text-2xl font-bold">{stats?.totalBatches || 0}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6">
                <div className="flex items-center gap-2 text-muted-foreground text-sm mb-1">
                  <FileText className="h-4 w-4" />
                  Total Records
                </div>
                <p className="text-2xl font-bold">{stats?.totalRecords || 0}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6">
                <div className="flex items-center gap-2 text-emerald-600 text-sm mb-1">
                  <CheckCircle2 className="h-4 w-4" />
                  Final Records
                </div>
                <p className="text-2xl font-bold text-emerald-600">
                  {stats?.totalFinalRecords || 0}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6">
                <div className="flex items-center gap-2 text-red-600 text-sm mb-1">
                  <XCircle className="h-4 w-4" />
                  Errors
                </div>
                <p className="text-2xl font-bold text-red-600">
                  {stats?.totalErrors || 0}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-6">
                <div className="flex items-center gap-2 text-amber-600 text-sm mb-1">
                  <Clock className="h-4 w-4" />
                  Pending Reviews
                </div>
                <p className="text-2xl font-bold text-amber-600">
                  {stats?.pendingAdjustments || 0}
                </p>
              </CardContent>
            </Card>
          </>
        )}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-medium">Batch Quality Distribution</CardTitle>
            <CardDescription>Records passed, failed, and pending per batch</CardDescription>
          </CardHeader>
          <CardContent>
            {barData.length > 0 ? (
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={barData}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                  <XAxis dataKey="name" className="text-xs" tick={{ fill: "var(--color-muted-foreground)", fontSize: 11 }} />
                  <YAxis className="text-xs" tick={{ fill: "var(--color-muted-foreground)", fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "var(--color-card)",
                      border: "1px solid var(--color-border)",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey="passed" fill="#22c55e" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="failed" fill="#ef4444" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="pending" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[260px] flex items-center justify-center text-muted-foreground text-sm">
                Upload a CSV file to see batch analytics
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-medium">Record Status</CardTitle>
            <CardDescription>Overall pipeline distribution</CardDescription>
          </CardHeader>
          <CardContent>
            {pieData.length > 0 ? (
              <ResponsiveContainer width="100%" height={260}>
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={55}
                    outerRadius={90}
                    paddingAngle={3}
                    dataKey="value"
                    label={({ name, value }) => `${name}: ${value}`}
                  >
                    {pieData.map((_, i) => (
                      <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[260px] flex items-center justify-center text-muted-foreground text-sm">
                No data yet
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent Batches Table */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-medium">Recent Batches</CardTitle>
          <CardDescription>Latest file uploads and processing results</CardDescription>
        </CardHeader>
        <CardContent>
          {batchesLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : batchList && batchList.length > 0 ? (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">Batch ID</TableHead>
                    <TableHead className="text-xs">File Name</TableHead>
                    <TableHead className="text-xs">Records</TableHead>
                    <TableHead className="text-xs">Score</TableHead>
                    <TableHead className="text-xs">Passed</TableHead>
                    <TableHead className="text-xs">Failed</TableHead>
                    <TableHead className="text-xs">Pending</TableHead>
                    <TableHead className="text-xs">Status</TableHead>
                    <TableHead className="text-xs">Date</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {batchList.map((batch) => (
                    <TableRow key={batch.id}>
                      <TableCell className="font-mono text-xs">
                        {batch.batchId.slice(0, 18)}
                      </TableCell>
                      <TableCell className="text-sm max-w-[160px] truncate">
                        {batch.fileName}
                      </TableCell>
                      <TableCell className="text-sm">{batch.recordCount}</TableCell>
                      <TableCell>
                        <span
                          className={`text-sm font-medium ${
                            Number(batch.qualityScoreAvg) >= 80
                              ? "text-emerald-600"
                              : Number(batch.qualityScoreAvg) >= 50
                                ? "text-amber-600"
                                : "text-red-600"
                          }`}
                        >
                          {batch.qualityScoreAvg
                            ? `${Number(batch.qualityScoreAvg).toFixed(0)}%`
                            : "—"}
                        </span>
                      </TableCell>
                      <TableCell className="text-sm text-emerald-600">
                        {batch.recordsPassed}
                      </TableCell>
                      <TableCell className="text-sm text-red-600">
                        {batch.recordsFailed}
                      </TableCell>
                      <TableCell className="text-sm text-amber-600">
                        {batch.recordsPending}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={`text-[10px] ${STATUS_COLORS[batch.status] || ""}`}
                        >
                          {batch.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {new Date(batch.createdAt).toLocaleDateString()}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <div className="py-12 text-center text-muted-foreground">
              <Upload className="h-10 w-10 mx-auto mb-3 opacity-40" />
              <p className="text-sm">No batches yet. Upload a CSV file to get started.</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Upload Dialog */}
      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Upload Vendor CSV</DialogTitle>
            <DialogDescription>
              Upload a CSV file for quality analysis and processing. The system will
              automatically detect schema, run quality checks, and suggest adjustments.
            </DialogDescription>
          </DialogHeader>
          <div
            className={`border-2 border-dashed rounded-lg p-8 text-center transition-colors ${
              dragOver
                ? "border-primary bg-primary/5"
                : "border-border hover:border-primary/50"
            }`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploadMutation.isPending ? (
              <div className="flex flex-col items-center gap-3">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
                <p className="text-sm text-muted-foreground">
                  Processing file...
                </p>
              </div>
            ) : (
              <>
                <Upload className="h-8 w-8 mx-auto mb-3 text-muted-foreground" />
                <p className="text-sm font-medium">
                  Drop CSV file here or click to browse
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Supports BOM, semicolons, and varying column formats
                </p>
              </>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFile(file);
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUploadOpen(false)}>
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
