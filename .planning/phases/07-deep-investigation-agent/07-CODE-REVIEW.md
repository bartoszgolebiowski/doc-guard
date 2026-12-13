# Phase 7 Code Review Log (4 Review → Fix Iterations)

## Iteration 1: Programmatic AC-4 DoD Enforcement
- **Finding:** `submit_verdict("APPROVE")` trusted the LLM to have called `test_minimal_diff` voluntarily.
- **Fix:** Added a deterministic programmatic DoD gate inside `runDeepInvestigation` (`src/core/verifier/deep-agent.ts`): when `submit_verdict("APPROVE")` includes a non-null snippet and steps remain, DocGuard runs `validateMinimalDiff` + secret-marker checks immediately and rejects the tool call with `"dod_failed": true` + `AC-4` feedback until the agent supplies a unique verbatim diff or sets `omit_diff: true`.

## Iteration 2: Reporter & CI Action Parity
- **Finding:** `src/cli/reporters/html-reporter.ts` fell back to `"Single-Pass Semantic Verification"` when `mode === "deep"`, and `action.yml` lacked an opt-in `deep` input.
- **Fix:** Added `"Deep Investigation Agent (Goal/AC/DoD + Tool Calling)"` mode label in `html-reporter.ts` and `reporter.ts`, and exposed `deep: "false"` in `action.yml`.

## Iteration 3: Token-Usage Deduplication & Local Proxy Resilience
- **Finding:** `deep-agent.ts` duplicated `addTokenUsage` / `createEmptyTokenUsage` from `agent-workflow.ts`, and final-step named `tool_choice` can fail on older local Ollama proxies.
- **Fix:** Consolidated `createEmptyTokenUsage` and `addTokenUsage` into `src/core/verifier/llm-client.ts`, imported by both `agent-workflow.ts` and `deep-agent.ts`; added automatic `tool_choice: "auto"` fallback on final step if named `tool_choice` throws.

## Iteration 4: DoD Gate Test Coverage & Zero-Warning Verification
- Added unit test verifying the programmatic `DOD_GATE_RETRY` loop in `tests/verifier/deep-agent.test.ts` (54/54 tests passing across 14 test files).
- Ran `npm run format` and `npm run check` (0 Biome warnings/errors, `tsc --noEmit` & `tsc` build green).
