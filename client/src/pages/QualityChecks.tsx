import { trpc } from "@/lib/trpc";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  ShieldCheck,
  ShieldAlert,
  ShieldX,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Info,
  FileText,
  MessageSquare,
  Download,
  Copy,
  Sparkles,
  Brain,
  ChevronDown,
  Loader2,
  TrendingUp,
  Circle,
} from "lucide-react";
import { useState, useMemo } from "react";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";

const SEVERITY_ICON: Record<string, React.ReactNode> = {
  HIGH: <ShieldX className="h-4 w-4 text-red-500" />,
  MEDIUM: <ShieldAlert className="h-4 w-4 text-amber-500" />,
  LOW: <Info className="h-4 w-4 text-blue-500" />,
};

const STATUS_BADGE: Record<string, string> = {
  PASSED: "bg-emerald-100 text-emerald-700 border-emerald-200",
  FAILED: "bg-red-100 text-red-700 border-red-200",
  WARNING: "bg-amber-100 text-amber-700 border-amber-200",
};

export default function QualityChecks() {
  const [selectedBatch, setSelectedBatch] = useState<string>("");
  const [filterSeverity, setFilterSeverity] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [showNegotiator, setShowNegotiator] = useState(false);
  const [showAISuggestions, setShowAISuggestions] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState<string>("");

  const { data: batchList, isLoading: batchesLoading } = trpc.batch.list.useQuery();
  const { data: batch } = trpc.batch.get.useQuery(
    { batchId: selectedBatch },
    { enabled: !!selectedBatch }
  );
  const { data: checks, isLoading: checksLoading } = trpc.quality.byBatch.useQuery(
    { batchId: selectedBatch },
    { enabled: !!selectedBatch }
  );
  const { data: summary } = trpc.quality.summary.useQuery(
    { batchId: selectedBatch },
    { enabled: !!selectedBatch }
  );
  const { data: feedback } = trpc.feedback.byBatch.useQuery(
    { batchId: selectedBatch },
    { enabled: !!selectedBatch }
  );

  const aiChatMutation = trpc.ai.chat.useMutation();

  // Define rule categories
  const ruleCategories = {
    "Data Integrity": ["NOT_NULL", "TYPE_CHECK", "DUPLICATE_CHECK"],
    "Business Logic": ["RANGE_CHECK", "ENUM_CHECK", "FORMAT_CHECK"],
    "Consistency": ["DAY_OVER_DAY", "EXPECTED_MOVEMENT"],
    "Schema Compliance": ["SCHEMA_COMPLIANCE"],
  };

  // Group checks by rule name first (for existing functionality)
  const grouped = useMemo(() => {
    if (!checks) return {};
    let filtered = checks;
    if (filterSeverity !== "all") {
      filtered = filtered.filter((c) => c.severity === filterSeverity);
    }
    if (filterStatus !== "all") {
      filtered = filtered.filter((c) => c.status === filterStatus);
    }
    const groups: Record<string, typeof checks> = {};
    for (const check of filtered) {
      const key = check.ruleName;
      if (!groups[key]) groups[key] = [];
      groups[key].push(check);
    }
    return groups;
  }, [checks, filterSeverity, filterStatus]);

  // Group by category and status
  const categorizedChecks = useMemo(() => {
    if (!checks) return { failed: {}, passed: {} };
    
    const result: Record<string, Record<string, { rule: string; checks: typeof checks }[]>> = {
      failed: {},
      passed: {},
    };

    // Initialize categories
    Object.keys(ruleCategories).forEach(category => {
      result.failed[category] = [];
      result.passed[category] = [];
    });
    result.failed["Other"] = [];
    result.passed["Other"] = [];

    // Group checks by status and category
    Object.entries(grouped).forEach(([ruleName, ruleChecks]) => {
      const category = Object.keys(ruleCategories).find(cat =>
        ruleCategories[cat as keyof typeof ruleCategories].includes(ruleName)
      ) || "Other";

      const failedInRule = ruleChecks.filter(c => c.status === "FAILED" || c.status === "WARNING");
      const passedInRule = ruleChecks.filter(c => c.status === "PASSED");

      if (failedInRule.length > 0) {
        result.failed[category].push({ rule: ruleName, checks: failedInRule });
      }
      if (passedInRule.length > 0) {
        result.passed[category].push({ rule: ruleName, checks: passedInRule });
      }
    });

    return result;
  }, [grouped, checks]);

  // Stats
  const totalChecks = checks?.length || 0;
  const passedChecks = checks?.filter((c) => c.status === "PASSED").length || 0;
  const failedChecks = checks?.filter((c) => c.status === "FAILED").length || 0;
  const warningChecks = checks?.filter((c) => c.status === "WARNING").length || 0;

  // Use the actual batch quality score from database
  const qualityScore = batch?.qualityScoreAvg ? parseFloat(batch.qualityScoreAvg) : 0;
  const isRejected = qualityScore < 50;

  // Generate AI analysis
  const generateAIAnalysis = async () => {
    if (!summary || !batch) return;
    
    setAiAnalysis("Generating analysis...");
    
    // Group summary by rule
    const ruleGroups = summary.reduce((acc, s) => {
      if (!acc[s.ruleName]) acc[s.ruleName] = 0;
      if (s.status === 'FAILED') acc[s.ruleName] += s.count;
      return acc;
    }, {} as Record<string, number>);

    const totalFailed = summary
      .filter(s => s.status === 'FAILED')
      .reduce((acc, s) => acc + s.count, 0);
    
    const recordCount = batch.recordCount || 0;
    const failRate = recordCount > 0 
      ? ((totalFailed / recordCount) * 100).toFixed(1) 
      : '0';

    const ruleFailures = Object.entries(ruleGroups)
      .sort(([, a], [, b]) => b - a)
      .map(([rule, count]) => `- ${rule}: ${count} failures`)
      .join('\n');

    const prompt = `You are a senior data quality analyst at a financial services firm reviewing vendor data submissions.

CONTEXT:
- File: ${batch.fileName}
- Quality Score: ${qualityScore}% (Threshold: 50% for acceptance, 80% for excellent)
- Total Records: ${recordCount}
- Failed: ${totalFailed} (${failRate}%)

FAILURE BREAKDOWN:
${ruleFailures}

YOUR TASK:
Provide a concise technical analysis in 4 sections:

1. ROOT CAUSE (1-2 sentences): What's systematically wrong? Is this a vendor export config issue, schema drift, or data quality problem?

2. TOP 3 ISSUES (bullet points): Prioritize by impact and fix effort.

3. VENDOR ACTION REQUIRED (specific steps): What should they fix before resubmission?

4. DOWNSTREAM RISK (1 sentence): Impact if processed as-is.

Be direct, technical, and actionable. Focus on patterns, not individual records.`;

    try {
      const result = await aiChatMutation.mutateAsync({ message: prompt });
      setAiAnalysis(String(result) || 'Analysis complete. Review the quality checks for details.');
    } catch (error) {
      console.error('Failed to generate AI analysis:', error);
      setAiAnalysis('AI analysis unavailable. The quality metrics above provide detailed failure information.');
    }
  };

  const handleExport = (type: 'csv' | 'report') => {
    // TODO: Implement export functionality
    console.log(`Export ${type} for batch ${selectedBatch}`);
  };

  const handleCopyEmail = () => {
    if (feedback?.aiNarrative) {
      navigator.clipboard.writeText(feedback.aiNarrative);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Quality Checks</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Monitor data quality and manage vendor feedback
        </p>
      </div>

      {/* File Selector */}
      <div className="flex items-center gap-3">
        <Select value={selectedBatch} onValueChange={setSelectedBatch}>
          <SelectTrigger className="w-[320px]">
            <SelectValue placeholder="Select a file to analyze..." />
          </SelectTrigger>
          <SelectContent>
            {batchList?.map((b) => (
              <SelectItem key={b.batchId} value={b.batchId}>
                {b.fileName} ({b.batchId.slice(0, 16)})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {!selectedBatch ? (
        <Card>
          <CardContent className="py-16 text-center text-muted-foreground">
            <ShieldCheck className="h-10 w-10 mx-auto mb-3 opacity-40" />
            <p className="text-sm">Select a file to view quality analysis</p>
          </CardContent>
        </Card>
      ) : checksLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Left Panel: Quality Rules Card */}
          <div className="space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-lg flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5" />
                  Quality Rules
                </CardTitle>
                <CardDescription>
                  Data validation results grouped by rule type
                </CardDescription>
              </CardHeader>
              <CardContent>
                {/* Quality Score */}
                <div className="mb-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-medium">Quality Score</span>
                    <Badge
                      variant={qualityScore >= 80 ? "default" : qualityScore >= 50 ? "secondary" : "destructive"}
                      className="text-sm"
                    >
                      {qualityScore.toFixed(1)}%
                    </Badge>
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-2">
                    <div
                      className={`h-2 rounded-full ${
                        qualityScore >= 80 ? "bg-green-500" :
                        qualityScore >= 50 ? "bg-yellow-500" : "bg-red-500"
                      }`}
                      style={{ width: `${Math.min(qualityScore, 100)}%` }}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    {qualityScore >= 80 ? "Excellent quality" :
                     qualityScore >= 50 ? "Requires attention" : "File rejected - vendor resubmission required"}
                  </p>
                </div>

                {/* Stats Cards */}
                <div className="grid grid-cols-2 gap-3 mb-4">
                  <div className="text-center p-3 bg-emerald-50 rounded-lg">
                    <CheckCircle2 className="h-5 w-5 text-emerald-600 mx-auto mb-1" />
                    <p className="text-lg font-bold text-emerald-600">{passedChecks}</p>
                    <p className="text-xs text-emerald-700">Passed</p>
                  </div>
                  <div className="text-center p-3 bg-red-50 rounded-lg">
                    <XCircle className="h-5 w-5 text-red-600 mx-auto mb-1" />
                    <p className="text-lg font-bold text-red-600">{failedChecks}</p>
                    <p className="text-xs text-red-700">Failed</p>
                  </div>
                </div>

                {/* Filters */}
                <div className="flex gap-2 mb-4">
                  <Select value={filterSeverity} onValueChange={setFilterSeverity}>
                    <SelectTrigger className="w-[120px] h-8">
                      <SelectValue placeholder="Severity" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All</SelectItem>
                      <SelectItem value="HIGH">High</SelectItem>
                      <SelectItem value="MEDIUM">Medium</SelectItem>
                      <SelectItem value="LOW">Low</SelectItem>
                    </SelectContent>
                  </Select>

                  <Select value={filterStatus} onValueChange={setFilterStatus}>
                    <SelectTrigger className="w-[120px] h-8">
                      <SelectValue placeholder="Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All</SelectItem>
                      <SelectItem value="PASSED">Passed</SelectItem>
                      <SelectItem value="FAILED">Failed</SelectItem>
                      <SelectItem value="WARNING">Warning</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Quality Checks - Categorized View */}
                <Accordion type="multiple" defaultValue={Object.keys(categorizedChecks.failed)} className="w-full space-y-2">
                  {Object.entries(ruleCategories).map(([category, rules]) => {
                    // Get all checks for this category (both failed and passed)
                    const categoryRules = [...(categorizedChecks.failed[category] || []), ...(categorizedChecks.passed[category] || [])];
                    const failedCount = (categorizedChecks.failed[category] || []).reduce((sum, r) => sum + r.checks.length, 0);
                    const passedCount = (categorizedChecks.passed[category] || []).reduce((sum, r) => sum + r.checks.length, 0);
                    const totalCount = failedCount + passedCount;
                    
                    if (totalCount === 0) return null;

                    return (
                      <AccordionItem 
                        key={category} 
                        value={category}
                        className={`border rounded-lg ${failedCount > 0 ? 'border-red-200 bg-red-50/30' : 'border-gray-200 bg-white'}`}
                      >
                        <AccordionTrigger className="px-4 hover:no-underline">
                          <div className="flex items-center gap-3 w-full">
                            <div className="flex items-center gap-2 flex-1">
                              {failedCount > 0 ? (
                                <XCircle className="h-4 w-4 text-red-500" />
                              ) : (
                                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                              )}
                              <span className="font-semibold text-sm">{category}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              {failedCount > 0 && (
                                <Badge variant="destructive" className="text-xs">
                                  {failedCount} failed
                                </Badge>
                              )}
                              <Badge variant="outline" className="text-xs text-muted-foreground">
                                {totalCount} total
                              </Badge>
                            </div>
                          </div>
                        </AccordionTrigger>
                        <AccordionContent className="px-4 pb-4">
                          <div className="space-y-2 pl-6">
                            {rules.map((ruleName) => {
                              // Find this rule in the category's checks
                              const ruleData = categoryRules.find(r => r.rule === ruleName);
                              const ruleChecks = ruleData?.checks || [];
                              const ruleFailed = ruleChecks.some(c => c.status === "FAILED" || c.status === "WARNING");
                              const ruleViolations = ruleChecks.filter(c => c.status === "FAILED" || c.status === "WARNING").length;

                              return (
                                <Collapsible key={ruleName}>
                                  <div className="flex items-center justify-between py-2 border-b last:border-b-0">
                                    <div className="flex items-center gap-2 flex-1">
                                      {ruleFailed ? (
                                        <XCircle className="h-3 w-3 text-red-500" />
                                      ) : ruleChecks.length > 0 ? (
                                        <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                                      ) : (
                                        <Circle className="h-3 w-3 text-gray-400" />
                                      )}
                                      <span className="font-mono text-xs">{ruleName}</span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      {ruleViolations > 0 ? (
                                        <>
                                          <span className="text-xs text-red-600 font-medium">{ruleViolations} violations</span>
                                          <CollapsibleTrigger asChild>
                                            <Button variant="ghost" size="sm" className="h-6 px-2">
                                              <ChevronDown className="h-3 w-3" />
                                            </Button>
                                          </CollapsibleTrigger>
                                        </>
                                      ) : (
                                        <span className="text-xs text-muted-foreground">
                                          {ruleChecks.length > 0 ? `${ruleChecks.length} passed` : 'No data'}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  {ruleViolations > 0 && (
                                    <CollapsibleContent className="pt-2">
                                      <div className="ml-5 border-l-2 border-red-300 pl-3">
                                        <Table>
                                          <TableHeader>
                                            <TableRow>
                                              <TableHead className="text-xs h-8">Field</TableHead>
                                              <TableHead className="text-xs h-8">Status</TableHead>
                                              <TableHead className="text-xs h-8">Message</TableHead>
                                            </TableRow>
                                          </TableHeader>
                                          <TableBody>
                                            {ruleChecks
                                              .filter(c => c.status === "FAILED" || c.status === "WARNING")
                                              .map((check) => (
                                                <TableRow key={check.id}>
                                                  <TableCell className="font-mono text-xs py-2">
                                                    {check.fieldName}
                                                  </TableCell>
                                                  <TableCell className="py-2">
                                                    <Badge className={STATUS_BADGE[check.status]}>
                                                      {check.status}
                                                    </Badge>
                                                  </TableCell>
                                                  <TableCell className="text-xs py-2">
                                                    {check.message}
                                                  </TableCell>
                                                </TableRow>
                                              ))}
                                          </TableBody>
                                        </Table>
                                      </div>
                                    </CollapsibleContent>
                                  )}
                                </Collapsible>
                              );
                            })}
                          </div>
                        </AccordionContent>
                      </AccordionItem>
                    );
                  })}
                </Accordion>
              </CardContent>
            </Card>
          </div>

          {/* Right Panel: AI Schema Negotiator */}
          <div className="space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-lg flex items-center gap-2">
                  <MessageSquare className="h-5 w-5" />
                  AI Schema Negotiator
                </CardTitle>
                <CardDescription>
                  Automated vendor communication for quality issues
                </CardDescription>
              </CardHeader>
              <CardContent>
                {/* AI Suggestions Stats Card - Always show when batch is selected */}
                {batch && summary && (
                  <div className="mb-4 p-4 bg-gradient-to-r from-blue-50 to-indigo-50 rounded-lg border border-blue-200">
                    <div className="flex items-start justify-between mb-3">
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <Sparkles className="w-4 h-4 text-blue-600" />
                          <h4 className="font-semibold text-blue-900">AI Analysis Available</h4>
                        </div>
                        <p className="text-xs text-blue-700">
                          Intelligent insights powered by AI
                        </p>
                      </div>
                      {aiAnalysis && aiAnalysis !== "Generating analysis..." && (
                        <span className="px-2 py-1 bg-blue-600 text-white text-xs rounded-full">
                          Ready
                        </span>
                      )}
                    </div>

                    {/* Quick Stats */}
                    <div className="grid grid-cols-3 gap-2 mb-3">
                      <div className="bg-white/60 p-2 rounded text-center">
                        <div className="text-lg font-bold text-blue-900">
                          {Object.keys(grouped).length}
                        </div>
                        <div className="text-xs text-blue-700">Rule Types</div>
                      </div>
                      <div className="bg-white/60 p-2 rounded text-center">
                        <div className="text-lg font-bold text-blue-900">
                          {failedChecks}
                        </div>
                        <div className="text-xs text-blue-700">Failures</div>
                      </div>
                      <div className="bg-white/60 p-2 rounded text-center">
                        <div className="text-lg font-bold text-blue-900">
                          {qualityScore.toFixed(1)}%
                        </div>
                        <div className="text-xs text-blue-700">Score</div>
                      </div>
                    </div>

                    <Button
                      onClick={() => {
                        setShowAISuggestions(!showAISuggestions);
                        if (!showAISuggestions && !aiAnalysis) {
                          generateAIAnalysis();
                        }
                      }}
                      className="w-full flex items-center justify-center gap-2"
                      variant={showAISuggestions ? "secondary" : "default"}
                    >
                      <Brain className="w-4 h-4" />
                      {showAISuggestions ? 'Hide AI Suggestions' : 'Show AI Suggestions'}
                      <ChevronDown className={`w-4 h-4 transition-transform ${showAISuggestions ? 'rotate-180' : ''}`} />
                    </Button>
                  </div>
                )}

                {/* AI Analysis Panel */}
                {showAISuggestions && batch && summary && (
                  <div className="space-y-4 mb-4">
                    {/* AI-Powered Analysis */}
                    <div className="bg-gradient-to-br from-indigo-50 to-blue-50 p-4 rounded-lg border border-indigo-200">
                      <div className="flex items-center gap-2 mb-3">
                        <Brain className="w-5 h-5 text-indigo-600" />
                        <h4 className="font-semibold text-indigo-900">AI-Powered Analysis</h4>
                      </div>
                      
                      {aiAnalysis === "Generating analysis..." ? (
                        <div className="flex items-center gap-2 text-sm text-gray-600">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Analyzing file quality patterns...
                        </div>
                      ) : aiAnalysis ? (
                        <div className="prose prose-sm max-w-none">
                          <pre className="whitespace-pre-wrap text-sm text-gray-800 font-sans bg-white/60 p-3 rounded">
                            {aiAnalysis}
                          </pre>
                        </div>
                      ) : (
                        <div className="text-sm text-gray-600">
                          Click "Show AI Suggestions" to generate analysis
                        </div>
                      )}
                    </div>

                    {/* Pattern Detection */}
                    <div className="bg-yellow-50 p-4 rounded-lg border border-yellow-200">
                      <h4 className="font-semibold text-yellow-900 mb-2 flex items-center gap-2">
                        <TrendingUp className="w-4 h-4" />
                        Detected Patterns
                      </h4>
                      <ul className="text-sm text-yellow-800 space-y-1">
                        {Object.entries(grouped)
                          .map(([rule, ruleChecks]) => ({
                            rule,
                            failCount: ruleChecks.filter(c => c.status === 'FAILED').length
                          }))
                          .filter(item => item.failCount > 0)
                          .sort((a, b) => b.failCount - a.failCount)
                          .slice(0, 3)
                          .map(({ rule, failCount }) => {
                            const recordCount = batch.recordCount || 1;
                            const pct = ((failCount / recordCount) * 100).toFixed(1);
                            return (
                              <li key={rule} className="flex items-center gap-2">
                                <span className="w-2 h-2 bg-yellow-500 rounded-full"></span>
                                <strong>{rule}</strong>: {failCount} failures ({pct}% of records)
                              </li>
                            );
                          })}
                      </ul>
                    </div>

                    {/* Risk Assessment */}
                    <div className={`p-4 rounded-lg border ${
                      qualityScore < 50 
                        ? 'bg-red-50 border-red-200' 
                        : qualityScore < 80
                        ? 'bg-orange-50 border-orange-200'
                        : 'bg-green-50 border-green-200'
                    }`}>
                      <h4 className="font-semibold mb-2 flex items-center gap-2">
                        <AlertTriangle className={`w-4 h-4 ${
                          qualityScore < 50 ? 'text-red-600' :
                          qualityScore < 80 ? 'text-orange-600' : 'text-green-600'
                        }`} />
                        Risk Assessment
                      </h4>
                      <p className="text-sm">
                        {qualityScore < 50 ? (
                          <>
                            <span className="font-semibold text-red-900">CRITICAL:</span>
                            <span className="text-red-800"> File quality below threshold. Recommend full vendor resubmission to prevent downstream data corruption.</span>
                          </>
                        ) : qualityScore < 80 ? (
                          <>
                            <span className="font-semibold text-orange-900">WARNING:</span>
                            <span className="text-orange-800"> Quality issues detected. Process with caution and notify vendor for future improvements.</span>
                          </>
                        ) : (
                          <>
                            <span className="font-semibold text-green-900">ACCEPTABLE:</span>
                            <span className="text-green-800"> File quality meets standards. Minor issues can be fixed automatically.</span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                )}

                {/* Vendor Feedback Section - Only show if rejected */}
                {isRejected ? (
                  <div className="space-y-4">
                    {/* Rejection Alert */}
                    <div className="bg-red-50 border border-red-200 rounded-lg p-4">
                      <div className="flex items-center gap-2 mb-2">
                        <ShieldX className="h-5 w-5 text-red-600" />
                        <span className="font-medium text-red-800">File Rejected</span>
                      </div>
                      <p className="text-sm text-red-700">
                        Quality score {qualityScore.toFixed(1)}% below 50% threshold.
                        File marked for vendor resubmission.
                      </p>
                    </div>

                    {/* Vendor Feedback Actions */}
                    <div className="space-y-3">
                      <button
                        onClick={() => setShowNegotiator(!showNegotiator)}
                        className="w-full bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg p-3 flex items-center gap-2 transition-colors"
                      >
                        <FileText className="h-4 w-4" />
                        {showNegotiator ? "Hide" : "Show"} Vendor Feedback
                      </button>

                      {showNegotiator && (
                        <div className="space-y-3">
                          {/* AI Narrative */}
                          {feedback?.aiNarrative && (
                            <div className="bg-gray-50 rounded-lg p-4">
                              <h4 className="font-medium mb-2 flex items-center gap-2">
                                <MessageSquare className="h-4 w-4" />
                                AI-Generated Communication
                              </h4>
                              <div className="text-sm text-gray-700 whitespace-pre-wrap">
                                {feedback.aiNarrative}
                              </div>
                            </div>
                          )}

                          {/* Export Actions */}
                          <div className="flex gap-2">
                            <button
                              onClick={() => handleExport('csv')}
                              className="flex-1 bg-green-50 hover:bg-green-100 text-green-700 border border-green-200 rounded-lg p-2 flex items-center justify-center gap-2 text-sm transition-colors"
                            >
                              <Download className="h-4 w-4" />
                              Annotated CSV
                            </button>
                            <button
                              onClick={() => handleExport('report')}
                              className="flex-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg p-2 flex items-center justify-center gap-2 text-sm transition-colors"
                            >
                              <FileText className="h-4 w-4" />
                              Summary Report
                            </button>
                            <button
                              onClick={handleCopyEmail}
                              className="flex-1 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded-lg p-2 flex items-center justify-center gap-2 text-sm transition-colors"
                            >
                              <Copy className="h-4 w-4" />
                              Copy Email
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-8 text-muted-foreground">
                    <CheckCircle2 className="h-10 w-10 mx-auto mb-3 opacity-40" />
                    <p className="text-sm">File quality is acceptable</p>
                    <p className="text-xs mt-1">No vendor feedback required</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}