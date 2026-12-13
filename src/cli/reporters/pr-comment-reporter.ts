import { computeSafeBacktickFence, type ReportContext } from "../reporter.js";
import { buildBatchAgentPrompt } from "./fix-prompt.js";

export const PR_COMMENT_MARKER = "<!-- docguard-pr-comment -->";
const MAX_PR_COMMENT_CHARS = 55_000;

/**
 * Renders a concise, idempotent GitHub Pull Request comment (< 55k chars)
 * with changed-contract context, minimal diffs, a collapsible 1-click
 * Cursor/Claude fix prompt, and a FinOps footer.
 */
export function renderPrCommentReport(ctx: ReportContext): string {
  const v = ctx.verification;
  const diff = ctx.contractDiff;
  const findings = v?.findings ?? [];
  const highCount = findings.filter((f) => f.severity === "HIGH").length;

  const lines: string[] = [PR_COMMENT_MARKER, "## DocGuard API Documentation Truth Check", ""];

  if (ctx.giantPrSkipped && diff) {
    lines.push(
      `> **Skipped (Giant-PR Guardrail):** **${diff.changedOperationKeys.length}** OpenAPI operations changed (threshold: \`--max-changed-ops=${ctx.maxChangedOps ?? 25}\`). Run a local full audit (\`docguard scan\`) or raise \`max-changed-ops\` to verify this PR.`,
      "",
    );
    return lines.join("\n");
  }

  if (diff && !diff.hasContractChanges) {
    lines.push(
      "> **Pass (No Contract Changes):** Zero OpenAPI contract changes detected in this PR (0 AI calls).",
      "",
    );
    return lines.join("\n");
  }

  if (findings.length === 0) {
    const diffInfo = diff
      ? ` across **${diff.changedOperationKeys.length}** changed operation(s)`
      : "";
    lines.push(
      `> **Pass:** All checked documentation excerpts aligned with the OpenAPI contract${diffInfo} (${v?.rejectedByCritic ?? 0} false positive(s) auto-blocked by Critic).`,
      "",
    );
    return lines.join("\n");
  }

  const headerBadge =
    highCount > 0
      ? `> **Action Required:** Detected **${highCount} HIGH-severity** runtime-breaking documentation contradiction(s) (**${findings.length}** total confirmed).`
      : `> **Review Recommended:** Detected **${findings.length}** documentation contradiction(s) (0 HIGH).`;
  lines.push(headerBadge, "");

  if (diff) {
    lines.push(
      `**OpenAPI Contract Diff:** ${diff.changedOperationKeys.length} changed operation(s) (${diff.breakingCount} breaking, ${diff.nonBreakingCount} non-breaking).`,
      "",
    );
  }

  lines.push(
    "| # | Severity | File & Lines | Category | OpenAPI Citation |",
    "| --- | --- | --- | --- | --- |",
  );
  findings.forEach((f, idx) => {
    const tag = f.isLlmsTxt ? " *(Agent-Readiness)*" : f.isAgentContext ? " *(Agent Context)*" : "";
    lines.push(
      `| ${idx + 1} | **${f.severity}** | \`${f.filePath}:L${f.symbolStartLine}-L${f.symbolEndLine}\`${tag} | \`${f.category}\` | \`${f.contractCitation}\` |`,
    );
  });
  lines.push("");

  for (let i = 0; i < findings.length; i += 1) {
    const f = findings[i]!;
    const block: string[] = [
      `### ${i + 1}. [${f.severity}] \`${f.filePath}:L${f.symbolStartLine}-L${f.symbolEndLine}\``,
      f.explanation,
      "",
    ];
    if (
      f.diffStatus === "VALID" &&
      f.originalSnippet !== undefined &&
      f.replacementSnippet !== undefined
    ) {
      const fence = computeSafeBacktickFence(`${f.originalSnippet}\n${f.replacementSnippet}`);
      block.push(
        `${fence}diff`,
        ...f.originalSnippet.split("\n").map((l) => `-${l}`),
        ...f.replacementSnippet.split("\n").map((l) => `+${l}`),
        fence,
        "",
      );
    }
    const candidate = `${lines.join("\n")}\n${block.join("\n")}`;
    if (candidate.length > MAX_PR_COMMENT_CHARS - 2500) {
      lines.push(
        `_Remaining ${findings.length - i} finding(s) omitted to stay within GitHub's PR comment size limit. Download the full report artifact for details._`,
        "",
      );
      break;
    }
    lines.push(...block);
  }

  const batchPrompt = buildBatchAgentPrompt(findings, ctx.specPath);
  const promptSection = [
    "<details>",
    "<summary>Copy 1-Click Fix Prompt for Cursor / Claude Code</summary>",
    "",
    "```markdown",
    batchPrompt,
    "```",
    "</details>",
    "",
  ].join("\n");

  if (lines.join("\n").length + promptSection.length < MAX_PR_COMMENT_CHARS - 500) {
    lines.push(promptSection);
  }

  const footerParts: string[] = [
    `Checked: ${v?.checkedPairs ?? 0} pair(s)`,
    `Critic-blocked FPs: ${v?.rejectedByCritic ?? 0}`,
  ];
  if (v?.tokenUsage && v.tokenUsage.llmCalls > 0) {
    footerParts.push(`Tokens: ${v.tokenUsage.totalTokens.toLocaleString("en-US")}`);
  }
  if ((v?.secretsRedacted ?? 0) > 0) {
    footerParts.push(`Secrets redacted: ${v!.secretsRedacted}`);
  }
  lines.push(`<sub>DocGuard · Zero Code Retention · ${footerParts.join(" · ")}</sub>`);

  return lines.join("\n");
}
