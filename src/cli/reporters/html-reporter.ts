import path from "node:path";
import type { VerifiedFinding } from "../../core/index.js";
import type { ReportContext } from "../reporter.js";
import { buildBatchAgentPrompt, buildFindingAgentPrompt } from "./fix-prompt.js";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDisplayPath(rawPath: string): string {
  const normalized = rawPath.replace(/\\/g, "/");
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length <= 2) {
    return normalized;
  }
  return `…/${parts.slice(-2).join("/")}`;
}

function renderFindingCard(finding: VerifiedFinding, index: number, specPath: string): string {
  const sevLower = finding.severity.toLowerCase();
  const llmsBadge = finding.isLlmsTxt
    ? '<span class="badge badge-agent">Agent-Readiness (llms.txt)</span>'
    : "";

  const criticBlock = finding.criticNotes
    ? `<div class="critic-note"><strong>Critic Verification:</strong> ${escapeHtml(finding.criticNotes)}</div>`
    : "";

  let diffHtml = "";
  if (
    finding.diffStatus === "VALID" &&
    finding.originalSnippet !== undefined &&
    finding.replacementSnippet !== undefined
  ) {
    const encodedRepl = escapeHtml(finding.replacementSnippet);
    diffHtml = `
      <div class="diff-grid">
        <div class="diff-pane diff-before">
          <div class="diff-header"><span>Before (Current Docs)</span></div>
          <pre><code>${escapeHtml(finding.originalSnippet)}</code></pre>
        </div>
        <div class="diff-pane diff-after">
          <div class="diff-header">
            <span>After (Minimal Fix)</span>
            <button class="copy-btn" type="button" data-copy="${encodedRepl}">Copy Fix</button>
          </div>
          <pre><code>${escapeHtml(finding.replacementSnippet)}</code></pre>
        </div>
      </div>`;
  } else if (finding.diffStatus === "FALLBACK_EXPLANATION_ONLY") {
    diffHtml = `<div class="fallback-box"><strong>Minimal Diff Omitted (VERF-04 Safety):</strong> ${escapeHtml(
      finding.diffFallbackReason ?? "Snippet not uniquely matchable in file.",
    )}</div>`;
  }

  const traceHtml =
    finding.agentTrace && finding.agentTrace.length > 0
      ? `<details class="trace-box">
          <summary>Agentic Verification Trace (${finding.agentTrace.length} steps)</summary>
          <ol class="trace-list">
            ${finding.agentTrace
              .map(
                (step) =>
                  `<li><span class="trace-stage">${escapeHtml(step.stage)}</span> <span class="trace-outcome">${escapeHtml(step.outcome)}</span>${
                    step.durationMs !== undefined
                      ? ` <span class="trace-ms">(${step.durationMs}ms)</span>`
                      : ""
                  }${step.detail ? `<div class="trace-detail">${escapeHtml(step.detail)}</div>` : ""}</li>`,
              )
              .join("")}
          </ol>
        </details>`
      : "";

  const agentPromptAttr = escapeHtml(buildFindingAgentPrompt(finding, specPath));

  return `
    <article class="finding-card sev-${sevLower}" data-severity="${finding.severity}" data-llms="${finding.isLlmsTxt || finding.isAgentContext ? "true" : "false"}" data-search="${escapeHtml(
      `${finding.filePath} ${finding.category} ${finding.contractCitation} ${finding.explanation}`.toLowerCase(),
    )}">
      <div class="card-top">
        <div class="card-badges">
          <span class="badge badge-${sevLower}">${finding.severity}</span>
          <span class="badge badge-cat">${escapeHtml(finding.category)}</span>
          ${llmsBadge}
          ${finding.isAgentContext && !finding.isLlmsTxt ? '<span class="badge badge-agent">Agent Context</span>' : ""}
        </div>
        <div class="card-actions">
          <span class="confidence-pill">${Math.round(finding.confidence * 100)}% confidence</span>
          <button class="copy-btn copy-prompt-btn" type="button" data-copy="${agentPromptAttr}" title="Copy ready-to-run prompt for Claude Code, Cursor, Antigravity, or Codex to fix & open a PR">Copy Agent Fix &amp; PR Prompt</button>
        </div>
      </div>
      <h3 class="card-title">#${index} &middot; <code>${escapeHtml(finding.filePath)}:L${finding.symbolStartLine}-L${finding.symbolEndLine}</code></h3>
      <div class="citation"><strong>OpenAPI Contract:</strong> <code>${escapeHtml(finding.contractCitation)}</code></div>
      <p class="explanation">${escapeHtml(finding.explanation)}</p>
      ${criticBlock}
      ${diffHtml}
      ${traceHtml}
    </article>`;
}

export function renderHtmlReport(ctx: ReportContext): string {
  const v = ctx.verification;
  const findings = v?.findings ?? [];
  const highCount = findings.filter((f) => f.severity === "HIGH").length;
  const medCount = findings.filter((f) => f.severity === "MEDIUM").length;
  const lowCount = findings.filter((f) => f.severity === "LOW").length;
  const modeLabel = ctx.dryRun
    ? "Dry Run (0 AI calls)"
    : v?.mode === "deep"
      ? "Deep Investigation Agent (Goal/AC/DoD + Tool Calling)"
      : v?.mode === "agentic"
        ? "Agentic Workflow (Detective → Critic → Self-Healing Diff)"
        : "Single-Pass Semantic Verification";

  const mainSection = ctx.dryRun
    ? `<section class="panel">
        <h2>Candidate Pair Preview (${ctx.candidatePairs.length})</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Priority</th><th>File</th><th>Lines</th><th>Match Type</th><th>OpenAPI Target</th></tr></thead>
            <tbody>
              ${ctx.candidatePairs
                .slice(0, 200)
                .map((p) => {
                  const target =
                    p.contractFact?.operationKey ??
                    p.relatedFacts
                      ?.map((f) => f.operationKey)
                      .slice(0, 2)
                      .join(", ") ??
                    "N/A";
                  return `<tr>
                    <td><span class="badge badge-cat">P${p.priority}</span></td>
                    <td><code>${escapeHtml(p.filePath)}</code>${
                      p.isLlmsTxt
                        ? ' <span class="badge badge-agent">Agent-Readiness</span>'
                        : p.isAgentContext
                          ? ' <span class="badge badge-agent">Agent Context</span>'
                          : ""
                    }</td>
                    <td>L${p.symbolStartLine}-L${p.symbolEndLine}</td>
                    <td><code>${escapeHtml(p.matchType)}</code></td>
                    <td><code>${escapeHtml(target)}</code></td>
                  </tr>`;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      </section>`
    : `<section class="findings-section">
        <div class="toolbar">
          <div class="filters">
            <button class="filter-btn active" data-filter="ALL">All (${findings.length})</button>
            <button class="filter-btn" data-filter="HIGH">HIGH (${highCount})</button>
            <button class="filter-btn" data-filter="MEDIUM">MEDIUM (${medCount})</button>
            <button class="filter-btn" data-filter="LOW">LOW (${lowCount})</button>
            <button class="filter-btn" data-filter="LLMS">Agent-Readiness</button>
          </div>
          <div class="toolbar-right">
            ${
              findings.length > 0
                ? `<button class="copy-btn copy-prompt-btn" type="button" data-copy="${escapeHtml(
                    buildBatchAgentPrompt(findings, ctx.specPath),
                  )}" title="Copy one master prompt to fix all confirmed findings and open a PR">Copy All-Findings Agent PR Prompt (${findings.length})</button>`
                : ""
            }
            <input id="searchInput" class="search-input" type="search" placeholder="Filter by file, category, or endpoint..." />
          </div>
        </div>
        ${
          findings.length === 0
            ? '<div class="empty-state"><h3>Zero High-Confidence Contradictions Detected</h3><p>All checked documentation excerpts aligned with the OpenAPI contract (threshold &ge; 0.85).</p></div>'
            : `<div id="findingsList" class="findings-list">${findings
                .map((f, i) => renderFindingCard(f, i + 1, ctx.specPath))
                .join("")}</div>`
        }
      </section>`;

  const rejectedSection =
    v && v.rejectedCandidates.length > 0
      ? `<details class="panel collapsible">
          <summary>Filtered &amp; Critic-Rejected Candidates (${v.rejectedCandidates.length})</summary>
          <ul class="simple-list">
            ${v.rejectedCandidates
              .map(
                (r) =>
                  `<li><span class="badge badge-cat">${escapeHtml(r.reason)}</span> <code>${escapeHtml(r.filePath)}:L${r.symbolStartLine}</code>${
                    r.critiqueNotes ? ` — ${escapeHtml(r.critiqueNotes)}` : ""
                  }</li>`,
              )
              .join("")}
          </ul>
        </details>`
      : "";

  const errorsSection =
    v && v.errors.length > 0
      ? `<details class="panel collapsible">
          <summary>Isolated Per-Check Verification Errors (${v.errors.length})</summary>
          <ul class="simple-list">
            ${v.errors
              .map(
                (e) =>
                  `<li><code>${escapeHtml(e.filePath)}</code> (${escapeHtml(e.pairId)}): ${escapeHtml(e.message)}</li>`,
              )
              .join("")}
          </ul>
        </details>`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>DocGuard Drift Audit Report</title>
<style>
  :root {
    --bg: #0b0f17;
    --surface: #121826;
    --surface-2: #182133;
    --border: #263147;
    --text: #e6edf7;
    --muted: #94a3b8;
    --high: #f87171;
    --high-bg: rgba(248, 113, 113, 0.14);
    --med: #fbbf24;
    --med-bg: rgba(251, 191, 36, 0.14);
    --low: #60a5fa;
    --low-bg: rgba(96, 165, 250, 0.14);
    --ok: #34d399;
    --accent: #818cf8;
    --accent-bg: rgba(129, 140, 248, 0.16);
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.55;
  }
  .container { max-width: 1120px; margin: 0 auto; padding: 32px 24px 64px; }
  header {
    display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start;
    gap: 16px; border-bottom: 1px solid var(--border); padding-bottom: 20px; margin-bottom: 24px;
  }
  .brand { font-size: 26px; font-weight: 700; margin: 0; letter-spacing: -0.02em; }
  .subtitle { color: var(--muted); margin: 6px 0 0; font-size: 14px; }
  .mode-pill {
    background: var(--accent-bg); color: var(--accent); border: 1px solid rgba(129,140,248,0.35);
    padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 600;
  }
  .kpi-grid {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 12px; margin-bottom: 28px;
  }
  .kpi {
    background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px;
  }
  .kpi-label { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; }
  .kpi-value { font-size: 28px; font-weight: 700; margin-top: 6px; }
  .kpi-high { color: var(--high); }
  .kpi-ok { color: var(--ok); }
  .kpi-accent { color: var(--accent); }
  .toolbar {
    display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center;
    gap: 12px; margin-bottom: 18px;
  }
  .toolbar-right { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .copy-prompt-btn {
    background: var(--accent-bg); color: #c7d2fe; border-color: rgba(129, 140, 248, 0.45);
    padding: 6px 12px; font-size: 12px; font-weight: 600;
  }
  .copy-prompt-btn:hover { background: rgba(129, 140, 248, 0.28); border-color: var(--accent); }
  .filters { display: flex; flex-wrap: wrap; gap: 8px; }
  .filter-btn {
    background: var(--surface); color: var(--muted); border: 1px solid var(--border);
    padding: 6px 12px; border-radius: 8px; font-size: 13px; cursor: pointer; font-weight: 500;
  }
  .filter-btn.active, .filter-btn:hover { background: var(--surface-2); color: var(--text); border-color: var(--accent); }
  .search-input {
    background: var(--surface); color: var(--text); border: 1px solid var(--border);
    border-radius: 8px; padding: 8px 12px; min-width: 260px; font-size: 13px;
  }
  .findings-list { display: flex; flex-direction: column; gap: 16px; }
  .finding-card {
    background: var(--surface); border: 1px solid var(--border); border-left: 4px solid var(--border);
    border-radius: 12px; padding: 20px;
  }
  .finding-card.sev-high { border-left-color: var(--high); }
  .finding-card.sev-medium { border-left-color: var(--med); }
  .finding-card.sev-low { border-left-color: var(--low); }
  .card-top { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
  .card-actions { display: flex; align-items: center; gap: 10px; }
  .verdict-banner {
    border-radius: 12px; padding: 14px 18px; margin-bottom: 20px; font-size: 14px; font-weight: 500;
    border: 1px solid var(--border);
  }
  .verdict-high { background: var(--high-bg); border-color: rgba(248, 113, 113, 0.4); color: #fecaca; }
  .verdict-ok { background: rgba(52, 211, 153, 0.12); border-color: rgba(52, 211, 153, 0.35); color: #a7f3d0; }
  .verdict-info { background: var(--accent-bg); border-color: rgba(129, 140, 248, 0.35); color: #c7d2fe; }
  .card-badges { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .badge {
    display: inline-block; font-size: 11px; font-weight: 700; padding: 3px 8px;
    border-radius: 6px; letter-spacing: 0.03em;
  }
  .badge-high { background: var(--high-bg); color: var(--high); }
  .badge-medium { background: var(--med-bg); color: var(--med); }
  .badge-low { background: var(--low-bg); color: var(--low); }
  .badge-cat { background: var(--surface-2); color: var(--text); border: 1px solid var(--border); }
  .badge-agent { background: var(--accent-bg); color: var(--accent); }
  .confidence-pill { font-size: 12px; color: var(--muted); font-weight: 600; }
  .card-title { margin: 12px 0 8px; font-size: 16px; font-weight: 600; }
  .citation {
    background: var(--surface-2); border: 1px solid var(--border); border-radius: 8px;
    padding: 8px 12px; font-size: 13px; margin-bottom: 12px;
  }
  .explanation { margin: 0 0 12px; color: var(--text); font-size: 14px; }
  .critic-note {
    font-size: 13px; color: var(--muted); background: rgba(52, 211, 153, 0.08);
    border: 1px solid rgba(52, 211, 153, 0.25); border-radius: 8px; padding: 8px 12px; margin-bottom: 12px;
  }
  .diff-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; margin-top: 12px; }
  .diff-pane { border-radius: 8px; overflow: hidden; border: 1px solid var(--border); background: #090d14; }
  .diff-header {
    display: flex; justify-content: space-between; align-items: center;
    padding: 6px 12px; font-size: 12px; font-weight: 600;
  }
  .diff-before .diff-header { background: rgba(248, 113, 113, 0.15); color: var(--high); }
  .diff-after .diff-header { background: rgba(52, 211, 153, 0.15); color: var(--ok); }
  .copy-btn {
    background: rgba(255,255,255,0.08); color: var(--text); border: 1px solid var(--border);
    border-radius: 6px; padding: 2px 8px; font-size: 11px; cursor: pointer;
  }
  .copy-btn:hover { border-color: var(--ok); }
  pre { margin: 0; padding: 12px; overflow-x: auto; font-size: 12.5px; line-height: 1.5; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  .fallback-box {
    font-size: 13px; color: var(--med); background: var(--med-bg);
    border-radius: 8px; padding: 8px 12px; margin-top: 10px;
  }
  .trace-box { margin-top: 12px; font-size: 12.5px; color: var(--muted); }
  .trace-box summary { cursor: pointer; font-weight: 600; color: var(--accent); }
  .trace-list { margin: 8px 0 0; padding-left: 20px; }
  .trace-list li { margin-bottom: 6px; }
  .trace-stage { font-weight: 700; color: var(--text); }
  .trace-outcome { color: var(--ok); font-weight: 600; }
  .trace-ms { color: var(--muted); }
  .trace-detail { color: var(--muted); margin-top: 2px; }
  .panel {
    background: var(--surface); border: 1px solid var(--border); border-radius: 12px;
    padding: 18px; margin-top: 20px;
  }
  .collapsible summary { cursor: pointer; font-weight: 600; }
  .simple-list { margin: 12px 0 0; padding-left: 20px; font-size: 13px; color: var(--muted); }
  .simple-list li { margin-bottom: 6px; }
  .empty-state {
    text-align: center; padding: 48px 24px; background: var(--surface);
    border: 1px solid var(--border); border-radius: 12px;
  }
  .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); }
  th { color: var(--muted); font-weight: 600; }
</style>
</head>
<body>
  <div class="container">
    <header>
      <div>
        <h1 class="brand">DocGuard Drift Audit Report</h1>
        <p class="subtitle">
          Spec: <code title="${escapeHtml(ctx.specPath)}">${escapeHtml(path.basename(ctx.specPath))}</code> (OpenAPI ${escapeHtml(ctx.extraction.specVersion)})
          &middot; Docs: <code title="${escapeHtml(ctx.docsPath)}">${escapeHtml(formatDisplayPath(ctx.docsPath))}</code>
        </p>
      </div>
      <span class="mode-pill">${escapeHtml(modeLabel)}</span>
    </header>

    <div class="verdict-banner ${ctx.dryRun ? "verdict-info" : highCount > 0 ? "verdict-high" : "verdict-ok"}">
      ${
        ctx.dryRun
          ? `<strong>Dry Run Preview:</strong> Discovered ${ctx.candidatePairs.length} candidate contract-to-doc pairs across ${ctx.docIndex.filesScanned} files with 0 AI calls.`
          : highCount > 0
            ? `<strong>Action Required:</strong> ${highCount} HIGH-severity runtime-breaking contradiction(s) confirmed (${v?.rejectedByCritic ?? 0} false positive(s) auto-blocked by Adversarial Critic).`
            : `<strong>Pass:</strong> Zero high-confidence (&ge; 0.85) runtime-breaking contradictions detected (${v?.rejectedByCritic ?? 0} false positive(s) auto-blocked by Adversarial Critic).`
      }
    </div>

    <section class="kpi-grid">
      <div class="kpi"><div class="kpi-label">Confirmed Findings</div><div class="kpi-value ${findings.length > 0 ? "kpi-high" : "kpi-ok"}">${findings.length}</div></div>
      <div class="kpi"><div class="kpi-label">HIGH Severity</div><div class="kpi-value ${highCount > 0 ? "kpi-high" : "kpi-ok"}">${highCount}</div></div>
      <div class="kpi"><div class="kpi-label">Files Scanned</div><div class="kpi-value">${ctx.docIndex.filesScanned}</div></div>
      <div class="kpi"><div class="kpi-label">OpenAPI Facts</div><div class="kpi-value">${ctx.extraction.facts.length}</div></div>
      <div class="kpi"><div class="kpi-label">Candidate Pairs</div><div class="kpi-value">${ctx.candidatePairs.length}</div></div>
      ${
        v
          ? `<div class="kpi"><div class="kpi-label">Critic Rejected FPs</div><div class="kpi-value kpi-accent">${v.rejectedByCritic}</div></div>
             <div class="kpi"><div class="kpi-label">LLM Tokens Used</div><div class="kpi-value kpi-accent">${(v.tokenUsage?.totalTokens ?? 0).toLocaleString("en-US")}</div></div>
             ${(v.secretsRedacted ?? 0) > 0 ? `<div class="kpi"><div class="kpi-label">Secrets Redacted</div><div class="kpi-value kpi-ok">${v.secretsRedacted}</div></div>` : ""}`
          : ""
      }
    </section>

    ${mainSection}
    ${rejectedSection}
    ${errorsSection}
  </div>

<script>
(function() {
  const buttons = document.querySelectorAll('.filter-btn');
  const search = document.getElementById('searchInput');
  const cards = Array.from(document.querySelectorAll('.finding-card'));
  let activeFilter = 'ALL';

  function applyFilters() {
    const q = (search ? search.value : '').trim().toLowerCase();
    for (const card of cards) {
      const sev = card.getAttribute('data-severity');
      const isLlms = card.getAttribute('data-llms') === 'true';
      const text = card.getAttribute('data-search') || '';
      const matchFilter =
        activeFilter === 'ALL' ||
        (activeFilter === 'LLMS' ? isLlms : sev === activeFilter);
      const matchSearch = !q || text.includes(q);
      card.style.display = (matchFilter && matchSearch) ? '' : 'none';
    }
  }

  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      buttons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeFilter = btn.getAttribute('data-filter') || 'ALL';
      applyFilters();
    });
  });
  if (search) search.addEventListener('input', applyFilters);

  document.querySelectorAll('.copy-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const text = btn.getAttribute('data-copy') || '';
      try {
        await navigator.clipboard.writeText(text);
        const orig = btn.textContent;
        btn.textContent = 'Copied!';
        setTimeout(() => { btn.textContent = orig; }, 1200);
      } catch {}
    });
  });
})();
</script>
</body>
</html>
`;
}
