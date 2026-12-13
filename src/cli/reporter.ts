import type {
  CandidatePair,
  ContractDiffResult,
  DocIndex,
  ExtractionResult,
  FindingSeverity,
  VerificationSummary,
  VerifiedFinding,
} from "../core/index.js";

export interface ReportContext {
  readonly specPath: string;
  readonly docsPath: string;
  readonly dryRun: boolean;
  readonly extraction: ExtractionResult;
  readonly docIndex: DocIndex;
  readonly candidatePairs: readonly CandidatePair[];
  readonly verification?: VerificationSummary;
  readonly contractDiff?: ContractDiffResult;
  readonly giantPrSkipped?: boolean;
  readonly maxChecks?: number;
  readonly maxTokens?: number;
  readonly maxChangedOps?: number;
}

const SEVERITY_RANK: Record<FindingSeverity, number> = {
  HIGH: 0,
  MEDIUM: 1,
  LOW: 2,
};

export function computeSafeBacktickFence(content: string): string {
  const matches = content.match(/`+/g);
  const longest = matches ? Math.max(...matches.map((m) => m.length)) : 0;
  return "`".repeat(Math.max(3, longest + 1));
}

function renderScanSummary(ctx: ReportContext): string[] {
  const v = ctx.verification;
  const highCount = v ? v.findings.filter((f) => f.severity === "HIGH").length : 0;
  const medCount = v ? v.findings.filter((f) => f.severity === "MEDIUM").length : 0;
  const lowCount = v ? v.findings.filter((f) => f.severity === "LOW").length : 0;

  const verdictLine = ctx.dryRun
    ? `> **DRY RUN PREVIEW:** Discovered **${ctx.candidatePairs.length}** candidate contract-to-doc pairs across **${ctx.docIndex.filesScanned}** files (0 AI calls).`
    : highCount > 0
      ? `> **ACTION REQUIRED:** Detected **${highCount} HIGH-severity** runtime-breaking documentation contradiction(s) (${v?.confirmedFindings ?? 0} total confirmed; ${v?.rejectedByCritic ?? 0} false positive(s) auto-blocked by Critic).`
      : (v?.confirmedFindings ?? 0) > 0
        ? `> **REVIEW RECOMMENDED:** Detected **${v?.confirmedFindings ?? 0}** non-breaking documentation contradiction(s) (0 HIGH; ${v?.rejectedByCritic ?? 0} false positive(s) auto-blocked by Critic).`
        : `> **PASS:** Zero high-confidence (\`>= 0.85\`) documentation contradictions detected (${v?.rejectedByCritic ?? 0} false positive(s) auto-blocked by Critic).`;

  const lines: string[] = [
    "# DocGuard Drift Audit Report",
    "",
    verdictLine,
    "",
    "## Scan Summary",
    "",
    "| Metric | Value |",
    "| --- | --- |",
    `| Mode | ${
      ctx.dryRun
        ? "Dry Run (0 AI calls)"
        : v?.mode === "deep"
          ? "Deep Investigation Agent (Goal/AC/DoD + Tool Calling)"
          : v?.mode === "agentic"
            ? "Agentic Verification (Detective → Critic → Self-Healing Diff)"
            : "Semantic Verification"
    } |`,
    `| OpenAPI Spec | \`${ctx.specPath}\` (OpenAPI ${ctx.extraction.specVersion}) |`,
    `| Docs Directory | \`${ctx.docsPath}\` |`,
    `| Files Scanned | ${ctx.docIndex.filesScanned} |`,
    ...(ctx.docIndex.filesSkippedOversized > 0
      ? [`| Oversized Files Skipped (>5 MB) | ${ctx.docIndex.filesSkippedOversized} |`]
      : []),
    ...(ctx.docIndex.totalSuppressedSymbols > 0
      ? [
          `| Inline Suppressed Hits (\`docguard-ignore\`) | ${ctx.docIndex.totalSuppressedSymbols} |`,
        ]
      : []),
    `| Contract Facts Extracted | ${ctx.extraction.facts.length} |`,
    `| Spec Warnings | ${ctx.extraction.warnings.length} |`,
    `| Candidate Pairs Found | ${ctx.candidatePairs.length} |`,
  ];

  if (ctx.dryRun) {
    const previewCap =
      ctx.maxChecks !== undefined
        ? Math.min(ctx.maxChecks, ctx.candidatePairs.length)
        : ctx.candidatePairs.length;
    const capped = ctx.candidatePairs.length - previewCap;
    lines.push(`| Candidate Pairs Checked | 0 (dry run) |`);
    if (ctx.maxChecks !== undefined) {
      lines.push(
        `| Planned Checks (--max-checks=${ctx.maxChecks}) | ${previewCap} (${capped} capped) |`,
      );
    }
  } else if (v) {
    lines.push(`| Candidate Pairs Checked | ${v.checkedPairs} |`);
    lines.push(`| Candidate Pairs Capped | ${v.cappedPairs} |`);
    if (v.budgetCappedPairs > 0) {
      lines.push(
        `| Token-Budget Capped (--max-tokens=${ctx.maxTokens ?? "?"}) | ${v.budgetCappedPairs} |`,
      );
    }
    lines.push(`| Verification Errors | ${v.erroredPairs} |`);
    lines.push(`| Filtered (< 0.85 Confidence) | ${v.filteredLowConfidence} |`);
    if (v.mode === "agentic") {
      lines.push(`| Critic-Rejected False Positives | ${v.rejectedByCritic} |`);
      if (v.schemaRepairRetries > 0) {
        lines.push(`| Schema Repair Retries | ${v.schemaRepairRetries} |`);
      }
      if (v.snippetRepairRetries > 0) {
        lines.push(`| Snippet Self-Healing Retries | ${v.snippetRepairRetries} |`);
      }
    }
    if (v.tokenUsage && v.tokenUsage.llmCalls > 0) {
      const estTag = v.tokenUsage.estimated ? " (est.)" : "";
      lines.push(
        `| LLM Tokens Used | ${v.tokenUsage.totalTokens.toLocaleString("en-US")}${estTag} across ${v.tokenUsage.llmCalls} call(s) (in: ${v.tokenUsage.promptTokens.toLocaleString("en-US")}, out: ${v.tokenUsage.completionTokens.toLocaleString("en-US")}) |`,
      );
    }
    if ((v.secretsRedacted ?? 0) > 0) {
      lines.push(`| Secrets Redacted Pre-LLM | ${v.secretsRedacted} |`);
    }
    lines.push(
      `| Confirmed Findings | **${v.confirmedFindings}** (HIGH: ${highCount}, MEDIUM: ${medCount}, LOW: ${lowCount}) |`,
    );
  }

  lines.push("");
  return lines;
}

function formatDocBadge(isLlmsTxt: boolean, isAgentContext?: boolean): string {
  if (isLlmsTxt) return " `[Agent-Readiness]`";
  if (isAgentContext) return " `[Agent Context]`";
  return "";
}

function renderDryRunPreview(pairs: readonly CandidatePair[]): string[] {
  const lines: string[] = ["## Candidate Pair Preview (Dry Run)", ""];
  if (pairs.length === 0) {
    lines.push("No candidate contract-to-doc pairs were discovered.");
    lines.push("");
    return lines;
  }

  // Group by file while preserving deterministic order
  const byFile = new Map<string, CandidatePair[]>();
  for (const pair of pairs) {
    const list = byFile.get(pair.filePath);
    if (list) {
      list.push(pair);
    } else {
      byFile.set(pair.filePath, [pair]);
    }
  }

  for (const [filePath, filePairs] of byFile.entries()) {
    const badge = formatDocBadge(filePairs[0]?.isLlmsTxt ?? false, filePairs[0]?.isAgentContext);
    lines.push(`### \`${filePath}\`${badge}`);
    lines.push("");
    lines.push("| Priority | Lines | Match Type | OpenAPI Target |");
    lines.push("| --- | --- | --- | --- |");
    for (const pair of filePairs) {
      const target =
        pair.contractFact?.operationKey ??
        (pair.relatedFacts && pair.relatedFacts.length > 0
          ? pair.relatedFacts
              .map((f) => f.operationKey)
              .slice(0, 3)
              .join(", ")
          : "N/A");
      lines.push(
        `| P${pair.priority} | L${pair.symbolStartLine}-L${pair.symbolEndLine} | \`${pair.matchType}\` | \`${target}\` |`,
      );
    }
    lines.push("");
  }

  return lines;
}

function renderFindingBlock(finding: VerifiedFinding, index: number): string[] {
  const lines: string[] = [
    `#### ${index}. [${finding.severity}] \`${finding.category}\` — \`${finding.filePath}:L${finding.symbolStartLine}-L${finding.symbolEndLine}\``,
    "",
    `- **OpenAPI Contract Citation:** \`${finding.contractCitation}\``,
    `- **Confidence:** ${finding.confidence.toFixed(2)}`,
    `- **Explanation:** ${finding.explanation}`,
    ...(finding.criticNotes ? [`- **Critic Verification:** ${finding.criticNotes}`] : []),
  ];

  if (
    finding.diffStatus === "VALID" &&
    finding.originalSnippet !== undefined &&
    finding.replacementSnippet !== undefined
  ) {
    const origFence = computeSafeBacktickFence(finding.originalSnippet);
    const replFence = computeSafeBacktickFence(finding.replacementSnippet);
    lines.push("", "**Minimal Diff Preview:**", "");
    lines.push("Before:");
    lines.push(`${origFence}text`);
    lines.push(finding.originalSnippet);
    lines.push(origFence);
    lines.push("After:");
    lines.push(`${replFence}text`);
    lines.push(finding.replacementSnippet);
    lines.push(replFence);
  } else if (finding.diffStatus === "FALLBACK_EXPLANATION_ONLY") {
    lines.push(
      `- **Suggested Diff:** Omitted by Minimal Diff guardrail (${finding.diffFallbackReason ?? "snippet not uniquely matchable"}).`,
    );
  }

  lines.push("");
  return lines;
}

function renderConfirmedFindings(findings: readonly VerifiedFinding[]): string[] {
  const lines: string[] = ["## Confirmed Contradictions", ""];
  if (findings.length === 0) {
    lines.push("No high-confidence (`>= 0.85`) documentation contradictions detected.");
    lines.push("");
    return lines;
  }

  // Group findings by file, ordering file groups by highest severity finding then filePath
  const byFile = new Map<string, VerifiedFinding[]>();
  for (const f of findings) {
    const list = byFile.get(f.filePath);
    if (list) {
      list.push(f);
    } else {
      byFile.set(f.filePath, [f]);
    }
  }

  const orderedGroups = Array.from(byFile.entries()).sort((a, b) => {
    const sevA = Math.min(...a[1].map((f) => SEVERITY_RANK[f.severity]));
    const sevB = Math.min(...b[1].map((f) => SEVERITY_RANK[f.severity]));
    if (sevA !== sevB) {
      return sevA - sevB;
    }
    return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
  });

  let counter = 1;
  for (const [filePath, fileFindings] of orderedGroups) {
    const badge = formatDocBadge(
      fileFindings[0]?.isLlmsTxt ?? false,
      fileFindings[0]?.isAgentContext,
    );
    lines.push(`### \`${filePath}\`${badge}`);
    lines.push("");
    for (const finding of fileFindings) {
      lines.push(...renderFindingBlock(finding, counter));
      counter += 1;
    }
  }

  return lines;
}

export function renderMarkdownReport(ctx: ReportContext): string {
  const lines: string[] = [...renderScanSummary(ctx)];

  if (ctx.dryRun) {
    lines.push(...renderDryRunPreview(ctx.candidatePairs));
  } else if (ctx.verification) {
    lines.push(...renderConfirmedFindings(ctx.verification.findings));

    if (ctx.verification.errors.length > 0) {
      lines.push("## Verification Errors (Isolated Per-Check Failures)", "");
      for (const err of ctx.verification.errors) {
        lines.push(`- \`${err.filePath}\` (\`${err.pairId}\`): ${err.message}`);
      }
      lines.push("");
    }
  }

  // Keep human Markdown concise: only surface non-circular actionable spec warnings (full list lives in report.agent.json)
  const actionableWarnings = ctx.extraction.warnings.filter((w) => w.code !== "CIRCULAR_REF");
  if (actionableWarnings.length > 0) {
    lines.push("## Actionable OpenAPI Extraction Warnings", "");
    for (const w of actionableWarnings) {
      lines.push(`- \`${w.code}\` (\`${w.pointer}\`): ${w.message}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}
