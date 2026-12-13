# Phase 7 Specification: Zero-Dependency Deep Investigation Agent (Goal / AC / DoD + Tools)

**Status:** Active (Final Feature Before Development Freeze)

---

## 1. Goal
Upgrade DocGuard's verification layer from a fixed 3-step prompt chain into an **escalating Deep Investigation Agent** powered by a zero-dependency native OpenAI Tool-Calling loop (`tools` / `tool_calls`), governed by an explicit **GOAL**, **Acceptance Criteria (AC)**, and **Definition of Done (DoD)** contract.

## 2. Escalation & FinOps Discipline
- **Fast Triage First:** Stage 1 Detective still runs on the redacted `±30`-line window (1 LLM call).
- **Escalation Trigger (`--deep`):** Escalate to the Deep Investigation Agent ONLY when Detective flags a contradiction (`is_contradiction: true`) OR returns an uncertain verdict (`0.40 <= confidence < 0.85`). Clearly clean pairs (`!is_contradiction && confidence >= 0.85`) skip deep investigation at 0 extra token cost.
- **Hard Bounds:** `maxSteps` (default `5`, configurable via `--max-steps <N>`) and full integration with `--max-tokens`.

## 3. Sandboxed Read-Only Tools (All Outputs Pre-Redacted)
1. `read_doc_lines({ start_line, end_line })` — Read up to 80 lines from the target file (always passed through `redactSecrets()`).
2. `lookup_openapi_op({ query, method? })` — Query the full parsed OpenAPI spec (`ExtractionResult.facts`) for related endpoints, webhooks, or auth schemes (returns up to 3 pruned facts, capped at 4 KB).
3. `search_docs({ query })` — Search across indexed docs (`DocIndex.files`) for up to 5 redacted matching lines (cross-file migration/auth/deprecation checks).
4. `test_minimal_diff({ original_snippet, replacement_snippet })` — Deterministic `VERF-04` + redaction self-check tool so the agent proves its diff is `VALID` before calling `submit_verdict`.
5. `submit_verdict(...)` — Terminal DoD tool accepting `APPROVE | REJECT`, `confidence`, `category`, `severity`, `contract_citation`, `explanation`, `critique_notes`, `original_snippet`, `replacement_snippet`, `omit_diff`, and `ac_summary`.

## 4. Zero-Bloat & Backward Compatibility
- Zero new npm dependencies.
- `LlmClient.chatWithTools` is optional; providers or tests without `chatWithTools` fall back cleanly to the existing Critic workflow.
- Every tool call + outcome is logged into `agentTrace` for full auditability in `report.html` and `report.agent.json`.
