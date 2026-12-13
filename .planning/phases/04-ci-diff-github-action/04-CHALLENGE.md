# Phase 4 Pre-Coding Artifact Challenge (5 Iterations)

Adversarial review of `04-SPEC.md` and `04-01-PLAN.md` before writing code.

---

## Iteration 1: `ENDPOINT_REMOVED` Matching Blind Spot (Correctness Bug Caught)
- **Challenge:** When an operation is removed in `head`, `buildCandidatePairs(headExtraction, docIndex)` produces `UNMATCHED_SPEC_ORIGIN_PATH` pairs with `contractFact: undefined`, so filtering only by `pair.contractFact.operationKey` would drop removed-endpoint hits!
- **Resolution:** In `filterCandidatePairsByDiff`, also match `UNMATCHED_SPEC_ORIGIN_PATH` and `PATH_MATCH_METHOD_MISMATCH` pairs against removed operations' normalized `pathTemplate` (converting `{param}` to `[^/]+` regex).

## Iteration 2: Fail-Fast `DOCGUARD_API_KEY` Breaks Deterministic No-Op (CI Friction Caught)
- **Challenge:** `runCli` currently validates `DOCGUARD_API_KEY` before scanning or diffing. In CI, a PR with 0 contract changes (or a Giant-PR skip) should exit `0` with 0 AI calls even if `DOCGUARD_API_KEY` is unset (e.g., fork PRs or docs-only commits).
- **Resolution:** Run `extractContractFacts` + `diffContractFacts` and check No-Op / Giant-PR **before** constructing `OpenAiCompatibleLlmClient`.

## Iteration 3: `git show` Breaks Relative OpenAPI `$ref` Files (Real-World CI Bug Caught)
- **Challenge:** Extracting only a single base spec file via `git show <base_sha>:<spec>` breaks any OpenAPI spec using relative `$ref: ./schemas/user.yaml`.
- **Resolution:** In `action.yml`, check out `<base_sha>` into a temporary detached `git worktree` (preserving all relative `$ref` files) with cleanup in an `always()` step, and gracefully fall back to Full Audit mode if the spec file is newly introduced in the PR.

## Iteration 4: Stale Red PR Comments After Fixes (UX Bug Caught)
- **Challenge:** If Commit 1 posts a drift warning comment and Commit 2 fixes all drift, staying silent leaves the stale red comment on the PR.
- **Resolution:** In `action.yml`, when findings drop to 0: if an existing `<!-- docguard-pr-comment -->` comment is found, update it to a green "All drift resolved" state; if no prior comment exists, stay 100% silent.

## Iteration 5: GitHub 65,536-Char PR Comment Limit (Reliability Bug Caught)
- **Challenge:** Large diffs + embedded `batchFixPrompt` could exceed GitHub's 65,536-char comment limit and trigger `HTTP 422`.
- **Resolution:** Enforce a safe 55,000-char cap in `renderPrCommentReport` with a clean truncation notice if exceeded.
