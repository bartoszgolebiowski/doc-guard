import type { ReportContext } from "../reporter.js";
import { buildBatchAgentPrompt, buildFindingAgentPrompt } from "./fix-prompt.js";

/**
 * Generates a verbose, machine-actionable JSON report specifically designed for
 * downstream AI coding agents (Cursor, Claude Code, Antigravity, CI fix bots).
 * Contains exact file paths, line ranges, verbatim excerpts, minimal diffs,
 * full Detective -> Critic -> Repair agent traces, and rejected candidate logs.
 */
function buildUnifiedDiffPreview(
  filePath: string,
  originalSnippet?: string,
  replacementSnippet?: string,
): string | null {
  if (originalSnippet === undefined || replacementSnippet === undefined) {
    return null;
  }
  return [
    `--- a/${filePath}`,
    `+++ b/${filePath}`,
    ...originalSnippet.split("\n").map((l) => `-${l}`),
    ...replacementSnippet.split("\n").map((l) => `+${l}`),
  ].join("\n");
}

export function renderAgentJsonReport(ctx: ReportContext): string {
  const v = ctx.verification;

  const payload = {
    schemaVersion: "1.0",
    generatedAt: new Date().toISOString(),
    tool: "docguard",
    mode: ctx.dryRun ? "dry-run" : (v?.mode ?? "agentic"),
    agentInstructions:
      "Review findings ordered by severity (HIGH first). For findings where patch.status === 'VALID', replace patch.originalSnippet with patch.replacementSnippet verbatim in location.relativePath without modifying surrounding prose. Never auto-push without human review.",
    batchFixPrompt:
      v && v.findings.length > 0 ? buildBatchAgentPrompt(v.findings, ctx.specPath) : null,
    inputs: {
      specPath: ctx.specPath,
      specVersion: ctx.extraction.specVersion,
      docsPath: ctx.docsPath,
      maxChecks: ctx.maxChecks ?? null,
      maxTokens: ctx.maxTokens ?? null,
    },
    summary: {
      filesScanned: ctx.docIndex.filesScanned,
      filesSkippedOversized: ctx.docIndex.filesSkippedOversized,
      suppressedSymbols: ctx.docIndex.totalSuppressedSymbols,
      contractFactsExtracted: ctx.extraction.facts.length,
      extractionWarnings: ctx.extraction.warnings.length,
      candidatePairsFound: ctx.candidatePairs.length,
      candidatePairsChecked: v?.checkedPairs ?? 0,
      candidatePairsCapped: v?.cappedPairs ?? 0,
      budgetCappedPairs: v?.budgetCappedPairs ?? 0,
      erroredPairs: v?.erroredPairs ?? 0,
      filteredLowConfidence: v?.filteredLowConfidence ?? 0,
      rejectedByCritic: v?.rejectedByCritic ?? 0,
      schemaRepairRetries: v?.schemaRepairRetries ?? 0,
      snippetRepairRetries: v?.snippetRepairRetries ?? 0,
      secretsRedacted: v?.secretsRedacted ?? 0,
      tokenUsage: v?.tokenUsage ?? {
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        llmCalls: 0,
        estimated: false,
      },
      confirmedFindings: v?.confirmedFindings ?? 0,
      severityBreakdown: {
        HIGH: v ? v.findings.filter((f) => f.severity === "HIGH").length : 0,
        MEDIUM: v ? v.findings.filter((f) => f.severity === "MEDIUM").length : 0,
        LOW: v ? v.findings.filter((f) => f.severity === "LOW").length : 0,
      },
    },
    findings: (v?.findings ?? []).map((f, idx) => ({
      id: `DG-${String(idx + 1).padStart(3, "0")}`,
      pairId: f.pairId,
      severity: f.severity,
      category: f.category,
      confidence: f.confidence,
      isAgentReadinessDoc: f.isLlmsTxt,
      isAgentContext: Boolean(f.isAgentContext),
      location: {
        relativePath: f.filePath,
        absolutePath: f.absolutePath,
        symbolStartLine: f.symbolStartLine,
        symbolEndLine: f.symbolEndLine,
        windowStartLine: f.windowStartLine,
        windowEndLine: f.windowEndLine,
      },
      contractCitation: f.contractCitation,
      explanation: f.explanation,
      criticNotes: f.criticNotes ?? null,
      patch: {
        status: f.diffStatus,
        fallbackReason: f.diffFallbackReason ?? null,
        originalSnippet: f.originalSnippet ?? null,
        replacementSnippet: f.replacementSnippet ?? null,
        unifiedDiff:
          f.diffStatus === "VALID"
            ? buildUnifiedDiffPreview(f.filePath, f.originalSnippet, f.replacementSnippet)
            : null,
        recommendedAction:
          f.diffStatus === "VALID"
            ? "Replace originalSnippet with replacementSnippet verbatim in target file."
            : "Inspect location.symbolStartLine..symbolEndLine manually and apply fix per explanation & contractCitation.",
      },
      totalDurationMs: (f.agentTrace ?? []).reduce((sum, s) => sum + (s.durationMs ?? 0), 0),
      agentFixPrompt: buildFindingAgentPrompt(f, ctx.specPath),
      excerpt: f.excerpt ?? null,
      agentTrace: f.agentTrace ?? [],
    })),
    rejectedCandidates: v?.rejectedCandidates ?? [],
    verificationErrors: v?.errors ?? [],
    extractionWarnings: ctx.extraction.warnings,
    ...(ctx.dryRun
      ? {
          candidatePreview: ctx.candidatePairs.map((p) => ({
            id: p.id,
            priority: p.priority,
            matchType: p.matchType,
            relativePath: p.filePath,
            isAgentReadinessDoc: p.isLlmsTxt,
            isAgentContext: Boolean(p.isAgentContext),
            symbolStartLine: p.symbolStartLine,
            symbolEndLine: p.symbolEndLine,
            operationKey: p.contractFact?.operationKey ?? null,
            relatedOperations: p.relatedFacts?.map((f) => f.operationKey) ?? [],
          })),
        }
      : {}),
  };

  return `${JSON.stringify(payload, null, 2)}\n`;
}
