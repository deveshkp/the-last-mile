import { trpc } from "@/lib/trpc";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  FileCode2,
  Plus,
  History,
  Eye,
  Sparkles,
  Loader2,
  CheckCircle2,
  Code,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Streamdown } from "streamdown";

export default function SchemaManager() {
  const [vendorId, setVendorId] = useState("V001");
  const [newSchemaOpen, setNewSchemaOpen] = useState(false);
  const [yamlContent, setYamlContent] = useState("");
  const [changeReason, setChangeReason] = useState("");
  const [viewYaml, setViewYaml] = useState<string | null>(null);
  const [analyzeOpen, setAnalyzeOpen] = useState(false);
  const [selectedBatchForAnalysis, setSelectedBatchForAnalysis] = useState("");

  const utils = trpc.useUtils();
  const { data: versions, isLoading } = trpc.schema.versions.useQuery({ vendorId });
  const { data: activeSchema } = trpc.schema.active.useQuery({ vendorId });

  // Map schema data to display-friendly format
  const activeDisplay = activeSchema
    ? {
        ...activeSchema,
        versionNumber: activeSchema.version,
        yamlContent: activeSchema.schemaYaml,
        schemaFields: activeSchema.fieldsJson,
        qualityRules: activeSchema.qualityRulesJson,
        isActive: activeSchema.status === "ACTIVE",
      }
    : null;
  const { data: batchList } = trpc.batch.list.useQuery();

  const createMutation = trpc.schema.create.useMutation({
    onSuccess: () => {
      utils.schema.versions.invalidate();
      utils.schema.active.invalidate();
      setNewSchemaOpen(false);
      setYamlContent("");
      setChangeReason("");
      toast.success("Schema version created");
    },
    onError: (err) => {
      toast.error(`Failed: ${err.message}`);
    },
  });

  const analyzeMutation = trpc.ai.analyzeSchema.useMutation({
    onSuccess: () => {},
    onError: (err) => {
      toast.error(`Analysis failed: ${err.message}`);
    },
  });

  // Parse active schema fields for display
  const activeFields = activeDisplay?.schemaFields
    ? (typeof activeDisplay.schemaFields === "string"
        ? JSON.parse(activeDisplay.schemaFields)
        : activeDisplay.schemaFields)
    : [];

  const activeRules = activeDisplay?.qualityRules
    ? (typeof activeDisplay.qualityRules === "string"
        ? JSON.parse(activeDisplay.qualityRules)
        : activeDisplay.qualityRules)
    : [];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Schema Management</h1>
          <p className="text-sm text-muted-foreground mt-1">
            YAML contract viewer with version history and AI analysis
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            className="gap-1"
            onClick={() => setAnalyzeOpen(true)}
          >
            <Sparkles className="h-4 w-4" />
            AI Analysis
          </Button>
          <Button className="gap-1" onClick={() => setNewSchemaOpen(true)}>
            <Plus className="h-4 w-4" />
            New Version
          </Button>
        </div>
      </div>

      <Tabs defaultValue="current" className="w-full">
        <TabsList>
          <TabsTrigger value="current" className="gap-1">
            <Eye className="h-3.5 w-3.5" />
            Current Contract
          </TabsTrigger>
          <TabsTrigger value="history" className="gap-1">
            <History className="h-3.5 w-3.5" />
            Version History
          </TabsTrigger>
        </TabsList>

        {/* Current Contract Tab */}
        <TabsContent value="current" className="space-y-4 mt-4">
          {!activeDisplay ? (
            <Card>
              <CardContent className="py-16 text-center text-muted-foreground">
                <FileCode2 className="h-10 w-10 mx-auto mb-3 opacity-40" />
                <p className="text-sm">No active schema contract. Create one to get started.</p>
              </CardContent>
            </Card>
          ) : (
            <>
              {/* Schema Info */}
              <Card>
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base font-medium">
                      Active Contract — v{activeDisplay.versionNumber}
                    </CardTitle>
                    <Badge variant="outline" className="bg-emerald-100 text-emerald-700 border-emerald-200">
                      <CheckCircle2 className="h-3 w-3 mr-1" />
                      Active
                    </Badge>
                  </div>
                  <CardDescription>
                    Vendor: {activeDisplay.vendorId} | Created:{" "}
                    {new Date(activeDisplay.createdAt).toLocaleDateString()}
                    {activeDisplay.changeReason && ` | Reason: ${activeDisplay.changeReason}`}
                  </CardDescription>
                </CardHeader>
              </Card>

              {/* Schema Fields */}
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base font-medium">
                    Schema Fields ({Array.isArray(activeFields) ? activeFields.length : 0})
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {Array.isArray(activeFields) && activeFields.length > 0 ? (
                    <div className="rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="text-xs">Field Name</TableHead>
                            <TableHead className="text-xs">Type</TableHead>
                            <TableHead className="text-xs">Required</TableHead>
                            <TableHead className="text-xs">Format</TableHead>
                            <TableHead className="text-xs">Aliases</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {activeFields.map((field: any, i: number) => (
                            <TableRow key={i}>
                              <TableCell className="font-mono text-xs font-medium">
                                {field.name}
                              </TableCell>
                              <TableCell>
                                <Badge variant="outline" className="text-[10px]">
                                  {field.type}
                                </Badge>
                              </TableCell>
                              <TableCell>
                                {field.required ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                                ) : (
                                  <span className="text-xs text-muted-foreground">—</span>
                                )}
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground">
                                {field.format || "—"}
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground">
                                {field.aliases?.join(", ") || "—"}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground text-center py-4">
                      No fields defined
                    </p>
                  )}
                </CardContent>
              </Card>

              {/* Quality Rules */}
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base font-medium">
                    Quality Rules ({Array.isArray(activeRules) ? activeRules.length : 0})
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {Array.isArray(activeRules) && activeRules.length > 0 ? (
                    <div className="rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="text-xs">Rule</TableHead>
                            <TableHead className="text-xs">Field</TableHead>
                            <TableHead className="text-xs">Severity</TableHead>
                            <TableHead className="text-xs">Parameters</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {activeRules.map((rule: any, i: number) => (
                            <TableRow key={i}>
                              <TableCell className="font-mono text-xs font-medium">
                                {rule.rule}
                              </TableCell>
                              <TableCell className="font-mono text-xs">
                                {rule.field || "—"}
                              </TableCell>
                              <TableCell>
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] ${
                                    rule.severity === "HIGH"
                                      ? "bg-red-100 text-red-700 border-red-200"
                                      : rule.severity === "MEDIUM"
                                        ? "bg-amber-100 text-amber-700 border-amber-200"
                                        : "bg-blue-100 text-blue-700 border-blue-200"
                                  }`}
                                >
                                  {rule.severity || "MEDIUM"}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground max-w-[200px] truncate">
                                {rule.params ? JSON.stringify(rule.params) : "—"}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground text-center py-4">
                      No quality rules defined
                    </p>
                  )}
                </CardContent>
              </Card>

              {/* Raw YAML */}
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base font-medium flex items-center gap-2">
                    <Code className="h-4 w-4" />
                    Raw YAML Contract
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <pre className="bg-muted/50 p-4 rounded-lg border text-xs font-mono overflow-x-auto max-h-[400px] overflow-y-auto whitespace-pre-wrap">
                    {activeDisplay.yamlContent}
                  </pre>
                </CardContent>
              </Card>
            </>
          )}
        </TabsContent>

        {/* Version History Tab */}
        <TabsContent value="history" className="mt-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-medium">
                Version History
              </CardTitle>
              <CardDescription>
                All schema versions for vendor {vendorId}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <div className="space-y-3">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <Skeleton key={i} className="h-14 w-full" />
                  ))}
                </div>
              ) : versions && versions.length > 0 ? (
                <div className="rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Version</TableHead>
                        <TableHead className="text-xs">Status</TableHead>
                        <TableHead className="text-xs">Fields</TableHead>
                        <TableHead className="text-xs">Rules</TableHead>
                        <TableHead className="text-xs">Reason</TableHead>
                        <TableHead className="text-xs">Created</TableHead>
                        <TableHead className="text-xs">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {versions.map((v) => {
                        const fields = v.fieldsJson
                          ? (typeof v.fieldsJson === "string"
                              ? JSON.parse(v.fieldsJson)
                              : v.fieldsJson)
                          : [];
                        const rules = v.qualityRulesJson
                          ? (typeof v.qualityRulesJson === "string"
                              ? JSON.parse(v.qualityRulesJson)
                              : v.qualityRulesJson)
                          : [];
                        const isActive = v.status === "ACTIVE";
                        return (
                          <TableRow key={v.id}>
                            <TableCell className="font-mono text-sm font-medium">
                              v{v.version}
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant="outline"
                                className={`text-[10px] ${
                                  isActive
                                    ? "bg-emerald-100 text-emerald-700 border-emerald-200"
                                    : "bg-slate-100 text-slate-600 border-slate-200"
                                }`}
                              >
                                {isActive ? "Active" : v.status}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-sm">
                              {Array.isArray(fields) ? fields.length : 0}
                            </TableCell>
                            <TableCell className="text-sm">
                              {Array.isArray(rules) ? rules.length : 0}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground max-w-[200px] truncate">
                              {v.changeReason || "—"}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {new Date(v.createdAt).toLocaleDateString()}
                            </TableCell>
                            <TableCell>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 text-xs gap-1"
                                onClick={() => setViewYaml(v.schemaYaml)}
                              >
                                <Eye className="h-3 w-3" />
                                View
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <div className="py-12 text-center text-muted-foreground">
                  <History className="h-10 w-10 mx-auto mb-3 opacity-40" />
                  <p className="text-sm">No schema versions yet</p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* New Schema Dialog */}
      <Dialog open={newSchemaOpen} onOpenChange={setNewSchemaOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Create New Schema Version</DialogTitle>
            <DialogDescription>
              Define a new YAML schema contract for vendor {vendorId}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium mb-1 block">Change Reason</label>
              <Input
                placeholder="e.g. Added COUPON field from vendor update"
                value={changeReason}
                onChange={(e) => setChangeReason(e.target.value)}
              />
            </div>
            <div>
              <label className="text-sm font-medium mb-1 block">YAML Content</label>
              <Textarea
                placeholder={`schema:\n  vendor_id: V001\n  fields:\n    - name: CUSIP\n      type: string\n      required: true\nquality_rules:\n  - rule: NOT_NULL\n    field: CUSIP\n    severity: HIGH`}
                value={yamlContent}
                onChange={(e) => setYamlContent(e.target.value)}
                rows={14}
                className="font-mono text-xs"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewSchemaOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (yamlContent.trim() && changeReason.trim()) {
                  createMutation.mutate({
                    vendorId,
                    yamlContent,
                    changeReason,
                  });
                } else {
                  toast.error("Please fill in all fields");
                }
              }}
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin mr-1" />
              ) : null}
              Create Version
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* View YAML Dialog */}
      <Dialog open={!!viewYaml} onOpenChange={() => setViewYaml(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Schema YAML</DialogTitle>
          </DialogHeader>
          <pre className="bg-muted/50 p-4 rounded-lg border text-xs font-mono overflow-x-auto max-h-[500px] overflow-y-auto whitespace-pre-wrap">
            {viewYaml}
          </pre>
          <DialogFooter>
            <Button variant="outline" onClick={() => setViewYaml(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* AI Analysis Dialog */}
      <Dialog open={analyzeOpen} onOpenChange={setAnalyzeOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              AI Contract Analysis
            </DialogTitle>
            <DialogDescription>
              Analyze a batch against the current schema contract
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Select
              value={selectedBatchForAnalysis}
              onValueChange={setSelectedBatchForAnalysis}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select a batch to analyze..." />
              </SelectTrigger>
              <SelectContent>
                {batchList?.map((b) => (
                  <SelectItem key={b.batchId} value={b.batchId}>
                    {b.fileName} ({b.batchId.slice(0, 16)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {analyzeMutation.data && (
              <div className="p-4 bg-muted/50 rounded-lg border text-sm prose prose-sm max-w-none max-h-[400px] overflow-y-auto">
                <Streamdown>{typeof analyzeMutation.data.analysis === "string" ? analyzeMutation.data.analysis : ""}</Streamdown>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAnalyzeOpen(false)}>
              Close
            </Button>
            <Button
              onClick={() => {
                if (selectedBatchForAnalysis) {
                  analyzeMutation.mutate({
                    vendorId,
                    batchId: selectedBatchForAnalysis,
                  });
                }
              }}
              disabled={analyzeMutation.isPending || !selectedBatchForAnalysis}
              className="gap-1"
            >
              {analyzeMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              Analyze
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
