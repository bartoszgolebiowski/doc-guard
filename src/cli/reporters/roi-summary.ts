import type { ReportContext } from "../reporter.js";

/**
 * Emits a strictly zero-code JSON metadata summary for Day-30 VP Engineering
 * pilot ROI reporting. Contains ZERO file contents, ZERO doc snippets, and
 * ZERO absolute paths.
 */
export function renderRoiSummaryJson(ctx: ReportContext): string {
  const v = ctx.verification;
  const diff = ctx.contractDiff;
  const findings = v?.findings ?? [];

  const payload = {
    schemaVersion: "1.0",
    tool: "docguard",
    zeroCodeRetention: true,
    generatedAt: new Date().toISOString(),
    mode: ctx.dryRun
      ? "dry-run"
      : ctx.giantPrSkipped
        ? "giant-pr-skipped"
        : diff && !diff.hasContractChanges
          ? "no-op"
          : (v?.mode ?? "agentic"),
    specVersion: ctx.extraction.specVersion,
    contractDiff: diff
      ? {
          hasContractChanges: diff.hasContractChanges,
          changedOperationsCount: diff.changedOperationKeys.length,
          removedOperationsCount: diff.removedOperationKeys.length,
          addedOperationsCount: diff.addedOperationKeys.length,
          breakingChangesCount: diff.breakingCount,
          nonBreakingChangesCount: diff.nonBreakingCount,
          giantPrSkipped: Boolean(ctx.giantPrSkipped),
        }
      : null,
    docs: {
      filesScanned: ctx.docIndex.filesScanned,
      suppressedSymbols: ctx.docIndex.totalSuppressedSymbols,
      candidatePairsFound: ctx.candidatePairs.length,
    },
    verification: {
      checkedPairs: v?.checkedPairs ?? 0,
      cappedPairs: v?.cappedPairs ?? 0,
      budgetCappedPairs: v?.budgetCappedPairs ?? 0,
      erroredPairs: v?.erroredPairs ?? 0,
      rejectedByCritic: v?.rejectedByCritic ?? 0,
      filteredLowConfidence: v?.filteredLowConfidence ?? 0,
      secretsRedacted: v?.secretsRedacted ?? 0,
      confirmedFindings: v?.confirmedFindings ?? 0,
      severityBreakdown: {
        HIGH: findings.filter((f) => f.severity === "HIGH").length,
        MEDIUM: findings.filter((f) => f.severity === "MEDIUM").length,
        LOW: findings.filter((f) => f.severity === "LOW").length,
      },
      tokenUsage: v?.tokenUsage ?? {
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        llmCalls: 0,
        estimated: false,
      },
    },
  };

  return JSON.stringify(payload, null, 2);
}
