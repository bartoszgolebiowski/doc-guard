# Live Demo-Repo Quality, Readability & Business-Value Loop (6 Iterations)

**Date:** 2026-12-13  
**Demo Repos Audited Live:** `langfuse` (731 docs), `qdrant` (3,702 docs), `resend` (`llms-full.txt`, 52k lines), `meilisearch` (632 docs)

## Before vs. After Measured Impact

| Metric (across 4 live demo repos) | Baseline Live Run | After 6-Iteration Loop |
| --- | --- | --- |
| **LLM Timeout Errors** | 8 timeouts (Langfuse 5, Resend 2, Meilisearch 1) | **1 timeout** (Langfuse 0, Meilisearch 0, Qdrant 0, Resend 1) |
| **Langfuse Historical FP Noise** | 3 raw findings (incl. `upgrade-v2-to-v3.mdx`) | **0 FPs** (`upgrade-guides/**` excluded + 2 FPs auto-blocked by Critic) |
| **Resend `llms-full.txt` Valid Diffs** | 0 / 4 valid diffs (all non-unique in 52k lines) | **4 / 4 valid diffs** via Snippet Self-Healing Retries (`4/4` healed!) |
| **Report Formats** | Markdown only | **3 formats:** `report.md`, interactive `report.html`, verbose `report.agent.json` |
| **Automated Test Suite** | 32 tests | **36 tests passing**, 0 warnings |

## Iteration Log

1. **Iteration 1 — Eliminate LLM Timeouts & Prompt Bloat (`llm-client.ts`, `prompt-builder.ts`, `agent-workflow.ts`):**
   - Compacted `relatedContractFacts` (stripping 20KB+ nested response schemas from 5 unrelated endpoints on `UNMATCHED_SPEC_ORIGIN_PATH`), raised `DEFAULT_LLM_TIMEOUT_MS` to `60_000`, and retried transient network/timeout errors once.
   - *Result:* Langfuse & Meilisearch timeouts dropped to **0**.
2. **Iteration 2 — Historical Doc Noise Hygiene (`discovery.ts`):**
   - Added `**/upgrade-guides/**` and `**/releases/**` to `DEFAULT_DOC_EXCLUDES` so historical migration guides stop consuming `--max-checks` budget.
3. **Iteration 3 — Self-Healing Diffs on Giant `llms-full.txt` (`agent-workflow.ts`):**
   - Upgraded `SNIPPET_REPAIR_SYSTEM_PROMPT` to expand non-unique snippets by 2–5 verbatim context lines while preserving headings and code fences.
   - *Result:* Resend's 52,000-line `llms-full.txt` went from **0/4 → 4/4 valid exact-once diffs** live!
4. **Iteration 4 — Executive Business-Value Readability (`reporter.ts`, `html-reporter.ts`):**
   - Added Executive Verdict Banner (`ACTION REQUIRED` / `PASS` with Critic FP block count) to both Markdown and HTML reports, cleaned ugly local cache paths to readable basenames (full path on hover), and added a **1-click Copy PR Snippet** button per finding in HTML.
5. **Iteration 5 — Downstream Agent Actionability (`agent-reporter.ts`):**
   - Added top-level `agentInstructions`, per-finding `unifiedDiff` (`--- a/...` / `+++ b/...`), and `totalDurationMs` to `report.agent.json`.
6. **Iteration 6 — Critic `omit_diff` Guardrail (`types.ts`, `agent-workflow.ts`):**
   - Caught live on Meilisearch & Resend that when Critic returns `REVISE` wanting to *remove* an unsafe drop-in replacement, `revised_replacement_snippet: null` previously kept Detective's old snippet. Added explicit `omit_diff: boolean` so Critic can cleanly suppress unsafe replacements while keeping the confirmed contradiction.
