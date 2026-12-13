import path from "node:path";
import type { VerifiedFinding } from "../../core/index.js";

/**
 * Generates a complete, self-contained prompt that can be pasted into any AI coding
 * harness (Antigravity, Claude Code, Cursor, Codex, Copilot) to fix a verified
 * documentation contradiction and open a maintainer-respectful Pull Request
 * containing all OpenAPI evidence, Critic insights, and implementation hints.
 */
export function buildFindingAgentPrompt(finding: VerifiedFinding, specPath: string): string {
  const specName = path.basename(specPath);
  const lines: string[] = [
    `Fix the following verified OpenAPI-to-documentation contradiction in this repository and open a focused Pull Request.`,
    "",
    "## Target Location",
    `- **File:** \`${finding.filePath}\` (lines ${finding.symbolStartLine}–${finding.symbolEndLine}; context window L${finding.windowStartLine}–L${finding.windowEndLine})`,
    `- **Severity / Category:** \`${finding.severity}\` / \`${finding.category}\` (confidence: ${Math.round(finding.confidence * 100)}%)`,
    ...(finding.isLlmsTxt
      ? [
          "- **Surface:** `llms.txt` / `llms-full.txt` (Agent-Readiness documentation consumed by AI coding agents)",
        ]
      : []),
    "",
    "## Authoritative OpenAPI Contract Evidence",
    `- **Spec:** \`${specName}\``,
    `- **Contract Citation:** \`${finding.contractCitation}\``,
    "",
    "## Contradiction & Insights",
    `- **What is broken:** ${finding.explanation}`,
  ];

  if (finding.criticNotes) {
    lines.push(`- **Reviewer / Critic Insights & Hints:** ${finding.criticNotes}`);
  }

  if (
    finding.diffStatus === "VALID" &&
    finding.originalSnippet !== undefined &&
    finding.replacementSnippet !== undefined
  ) {
    lines.push(
      "",
      "## Verified Minimal Diff (apply verbatim — do NOT rewrite surrounding prose)",
      "Replace:",
      "```text",
      finding.originalSnippet,
      "```",
      "With:",
      "```text",
      finding.replacementSnippet,
      "```",
    );
  } else {
    lines.push(
      "",
      "## Fix Guidance (Manual Inspection Required)",
      `- **Why no drop-in snippet was auto-generated:** ${
        finding.diffFallbackReason ??
        "The Critic/Verifier determined that no blind 1-line replacement is safe without inspecting surrounding context."
      }`,
      `- Inspect \`${finding.filePath}\` around lines ${finding.symbolStartLine}–${finding.symbolEndLine} and apply the smallest accurate fix aligned with \`${finding.contractCitation}\` (or verify whether the OpenAPI spec itself needs updating if the endpoint is live).`,
    );
  }

  lines.push(
    "",
    "## Execution & Pull Request Checklist",
    "1. Read the target file around the cited line range to confirm exact context before editing.",
    "2. Apply ONLY the minimal surgical fix — do NOT reformat unrelated sections, rewrite prose, or touch unrelated files.",
    "3. Run any local docs build/lint/link checks if configured in this repo.",
    "4. Create a clean feature branch (e.g. `fix/docs-openapi-drift`) and commit the minimal change.",
    "5. Open a Pull Request whose description clearly includes:",
    "   - The exact file and line range fixed",
    "   - The OpenAPI contract citation (`" +
      finding.contractCitation +
      "`) as authoritative proof",
    "   - The root-cause explanation and Reviewer/Critic insights on why this broke developer/agent integrations",
    "   - A concise before/after summary (no promotional or sales language).",
  );

  return lines.join("\n");
}

/**
 * Generates a single master prompt covering all confirmed findings in a scan so
 * a coding harness can fix them together and open one surgical Pull Request.
 */
export function buildBatchAgentPrompt(
  findings: readonly VerifiedFinding[],
  specPath: string,
): string {
  const specName = path.basename(specPath);
  const lines: string[] = [
    `Fix the following ${findings.length} verified OpenAPI-to-documentation contradiction(s) in this repository and open a single focused Pull Request.`,
    `Authoritative OpenAPI spec: \`${specName}\`.`,
    "",
    "## Verified Findings & Fix Hints",
  ];

  findings.forEach((f, idx) => {
    lines.push(
      "",
      `### ${idx + 1}. [${f.severity}] \`${f.category}\` — \`${f.filePath}:L${f.symbolStartLine}-L${f.symbolEndLine}\``,
      `- **OpenAPI Citation:** \`${f.contractCitation}\``,
      `- **Explanation:** ${f.explanation}`,
    );
    if (f.criticNotes) {
      lines.push(`- **Insights & Hints:** ${f.criticNotes}`);
    }
    if (
      f.diffStatus === "VALID" &&
      f.originalSnippet !== undefined &&
      f.replacementSnippet !== undefined
    ) {
      lines.push(
        "- **Verified Minimal Diff:**",
        "```diff",
        ...f.originalSnippet.split("\n").map((l) => `- ${l}`),
        ...f.replacementSnippet.split("\n").map((l) => `+ ${l}`),
        "```",
      );
    } else {
      lines.push(
        `- **Fix Hint:** No auto-snippet emitted (${f.diffFallbackReason ?? "requires contextual edit"}). Inspect lines ${f.symbolStartLine}–${f.symbolEndLine} and fix minimally per OpenAPI citation.`,
      );
    }
  });

  lines.push(
    "",
    "## Execution & Pull Request Checklist",
    "1. Inspect each cited file and line range before editing; skip any item if local context shows it is intentional.",
    "2. Apply strictly minimal diffs — zero unrelated prose rewrites or formatting churn.",
    "3. Run repository docs build/lint checks if available.",
    "4. Commit changes on a clean branch and open a Pull Request summarizing each fix with its OpenAPI citation, root-cause insight, and before/after diff.",
  );

  return lines.join("\n");
}
