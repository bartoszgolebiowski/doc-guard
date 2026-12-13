# Phase 8 Code Review Log (4 Implementation Review → Fix Iterations)

## Iteration 1: Caught Missing `F1` Allowlist Cases in Smoke Tier
- **Finding:** `SMOKE_DEFAULT_IDS` referenced `"trap-omitted-optional"` and `"trap-placeholders"`, while `cases.json` uses `"trap-omitted-optional-param"` and `"trap-placeholder-values"` — causing `eval:dev` to skip `F1` Allowlist traps.
- **Fix:** Corrected both IDs in `scripts/eval-golden.mjs`; `eval:dev` now covers all 7 fragility areas (`F1..F7`: 9 smoke cases + 4 CLI E2E checks).

## Iteration 2: Hardened `diffMatch` for `expectValidDiff: false`
- **Finding:** `finding?.diffStatus === "FALLBACK_EXPLANATION_ONLY"` missed `NOT_PROVIDED` when `expectValidDiff === false`.
- **Fix:** Changed to `finding?.diffStatus !== "VALID"`.

## Iteration 3: Strict CLI Flag Validation
- **Finding:** Unknown flags passed to `scripts/eval-golden.mjs` (e.g. typo `--teir`) were silently ignored.
- **Fix:** Fail fast with exit code `1` and clear error message on unknown options.

## Iteration 4: Injectable `fetchImpl` & Offline Unit Tests for Langfuse Uploader
- **Finding:** `scripts/lib/langfuse-push.mjs` had no automated test coverage.
- **Fix:** Added optional `fetchImpl` parameter and created `tests/cli/eval-langfuse.test.ts` verifying no-op without keys, Basic Auth header, `/api/public/ingestion` URL normalization, and `BOOLEAN` (`0`/`1`) score batch payload.
