# Phase 2: Semantic Drift Verification & Minimal Diff Guardrails - Context

**Gathered:** 2026-12-12
**Status:** Ready for execution

<domain>
## Phase Boundary

Semantically verify isolated `CandidatePair` items (one `ContractFact` or related candidate facts + verbatim `±30`-line doc excerpt) using a provider-agnostic OpenAI-compatible HTTP `LlmClient` interface (`VERF-01`), enforcing strict structured JSON output (`VERF-02`), a hard `< 0.85` confidence gate (`VERF-03`), and unique-snippet / no-unrelated-deletion Minimal Diff post-processing with clean explanation-only fallback (`VERF-04`). Validate `< 5%` FPR (`>= 95%` precision) against a human-labeled golden fixture suite deterministically offline.

CLI argument parsing and Markdown outreach report generation (`REPT-01`, `REPT-02`) are Phase 3.
</domain>

<decisions>
## Implementation Decisions

- **D-11 (Provider-Agnostic `LlmClient`):** Define a minimal `LlmClient` interface (`verify(prompt: VerificationPrompt): Promise<string>`) in `src/core/verifier/llm-client.ts`, backed by a zero-dependency `OpenAiCompatibleLlmClient` using Node's native `fetch` (`DOCGUARD_API_KEY`, `DOCGUARD_BASE_URL` defaulting to `https://api.openai.com/v1`, `DOCGUARD_MODEL` defaulting to `gpt-4o-mini`, `temperature: 0`, `response_format: { type: "json_object" }`). All automated tests inject deterministic mock/replay clients with zero live network calls.
- **D-12 (Strict Verdict Schema & Contradiction Taxonomy):** Enforce all 9 contradiction categories (`WRONG_METHOD`, `REMOVED_OR_RENAMED_PATH`, `MISSING_REQUIRED_PARAM`, `RENAMED_OR_REMOVED_FIELD`, `INCOMPATIBLE_TYPE_OR_ENUM`, `WRONG_AUTH_SCHEME`, `WRONG_STATUS_CODE`, `UNDOCUMENTED_DEPRECATION`, `CONTRADICTED_CONSTRAINT_OR_DEFAULT`), severity (`HIGH` | `MEDIUM` | `LOW`), `confidence` (`0.0–1.0`), non-empty `contract_citation`, `explanation` (`<= 2` sentences), and optional `original_snippet` / `replacement_snippet`.
- **D-13 (Non-Contradiction Allowlist & Isolation):** Prompt builder transmits ONLY the isolated `ContractFact` (or `relatedFacts`) and the `±30`-line `excerpt`, explicitly instructing the model to return `is_contradiction: false` for all 6 Allowlist cases (omitted optional params, truncated responses, illustrative placeholders, unmentioned endpoints, conceptual prose, external URLs).
- **D-14 (Hard Confidence Gate & Graceful Failure Isolation):** Discard any `is_contradiction: true` verdict with `confidence < 0.85` (tracking `filteredLowConfidence`). Catch per-pair LLM/parse errors independently so a single failed check increments `erroredPairs` without aborting completed findings.
- **D-15 (Minimal Diff Safety Post-Processor):** Verify `original_snippet` occurs **exact-once** in the target file (CRLF-normalized), differs from `replacement_snippet`, and does not delete Markdown headings or >60% of a multi-line block. On any failure, emit `diffStatus: "FALLBACK_EXPLANATION_ONLY"` with `diffFallbackReason` and omit the broken snippet (`VERF-04`).
- **D-16 (Golden Suite Offline + Optional Live Eval):** Build `tests/fixtures/golden/` covering all 9 contradiction categories and all 6 Allowlist traps + borderline confidence + non-unique snippet cases, verifying `< 5%` FPR (`>= 95%` precision) deterministically in `vitest`, plus a standalone `scripts/eval-golden.mjs` ready for live `DOCGUARD_API_KEY` evaluation.
</decisions>
