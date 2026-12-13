# Phase 4 Specification: OpenAPI Contract Diffing (`base..head`) & Thin GitHub Action

**Milestone:** v1.1 (MVP 1 — CI Automation for Paid Pilots)
**Requirements Covered:** `ACTN-01`, `ACTN-02`
**Status:** Draft (Pending 5-Iteration Challenge)

---

## 1. Goal

Turn DocGuard from a Full-Audit CLI into a **zero-noise, deterministic-first CI PR gate** for API-first SaaS & DevTools teams (API + MCP + CLI):
- **0 contract changes = 0 AI calls, 0 PR comments** (deterministic No-Op).
- When an OpenAPI spec changes in a PR, diff `base` vs `head` deterministically, verify **only** documentation excerpts impacted by changed/removed operations, and post **1 idempotent PR comment** with minimal diffs + 1-click Cursor/Claude fix prompt.
- Emit an optional **zero-code ROI summary JSON** (0 source snippets, 0 paths leaked) for Day-30 VP Engineering pilot reporting.

---

## 2. Requirements & Acceptance Criteria

### ACTN-01: Deterministic OpenAPI Contract Diffing (`src/core/contracts/diff.ts`)
- Compare `base: ExtractionResult` vs `head: ExtractionResult` purely on structured `ContractFact` objects (prose descriptions are already stripped, so prose-only edits produce **0 contract changes**).
- Emit `ContractChange` records with:
  - `operationKey` (`METHOD /path`)
  - `kind`: `ENDPOINT_REMOVED` | `ENDPOINT_ADDED` | `PARAM_CHANGED` | `SCHEMA_FIELD_MODIFIED` | `RESPONSE_CODE_CHANGED` | `AUTH_CHANGED` | `DEPRECATED`
  - `impact`: `BREAKING` | `NON_BREAKING`
  - `summary`: concise 1-line deterministic description
- Breaking classification rules:
  - `ENDPOINT_REMOVED` → `BREAKING`
  - `ENDPOINT_ADDED` → `NON_BREAKING`
  - `PARAM_CHANGED`: param removed, optional→required, type/enum narrowed → `BREAKING`; optional param added → `NON_BREAKING`
  - `SCHEMA_FIELD_MODIFIED`: request body schema changed (required added, field removed, type/enum changed) or response schema changed → `BREAKING` (additive optional fields → `NON_BREAKING`)
  - `RESPONSE_CODE_CHANGED`: 2xx response removed → `BREAKING`; new status code added → `NON_BREAKING`
  - `AUTH_CHANGED`: auth requirement added or changed → `BREAKING`; auth relaxed → `NON_BREAKING`
  - `DEPRECATED`: `false → true` → `NON_BREAKING` (still impacts docs!)
- **CandidatePair Scoping (`filterCandidatePairsByDiff`):**
  - Given `ContractDiffResult` and `CandidatePair[]`:
    - If `changedOperations.size === 0` → return `[]` (**0 AI calls**).
    - Keep pairs whose `contractFact.operationKey` is in `changedOperations`, OR `relatedFacts` overlaps `changedOperations`, OR (`matchType === "UNMATCHED_SPEC_ORIGIN_PATH"` and the unmatched path matches a `REMOVED` operation's path!).
    - Exclude `ENDPOINT_ADDED`-only operations from triggering checks (unmentioned new endpoints are in the Non-Contradiction Allowlist anyway, though if an existing doc already references that path, keep it!).

### ACTN-02: CLI Diff Mode, PR Comment Reporter, Zero-Code ROI Summary & Thin GitHub Action
- **CLI Flags (`src/cli/args.ts`):**
  - `--base-spec <path>` — Compare `--base-spec` against `--spec` (head) in incremental diff mode.
  - `--max-changed-ops <N>` — Giant-PR guardrail (default `25`). If `changedOperations.size > maxChangedOps`, skip LLM verification cleanly, exit `0`, and report `giantPrSkipped: true`.
  - `--format pr-comment` — Concise GitHub PR comment Markdown with idempotent marker `<!-- docguard-pr-comment -->`, changed-operations summary, confirmed findings with before/after diffs, `<details>` 1-click Copy Cursor/Claude Fix Prompt, and FinOps footer.
  - `--summary-json <file>` — Write a **zero-code ROI metadata JSON** (`schemaVersion`, `timestamp`, `mode`, `changedOperationsCount`, `breakingChangesCount`, `giantPrSkipped`, `candidatePairsFound`, `candidatePairsChecked`, `confirmedFindings`, `highCount`, `rejectedByCritic`, `secretsRedacted`, `tokenUsage` — zero file contents, zero snippets, zero absolute paths).
- **Composite GitHub Action (`action.yml`):**
  - Runs locally inside the customer's GitHub Actions runner (Zero Code Retention, BYOK).
  - Inputs: `spec`, `base-spec` (optional; if omitted on `pull_request`, extracts `git show <base_sha>:<spec>` automatically!), `docs`, `exclude`, `max-checks`, `max-tokens`, `max-changed-ops`, `fail-on-drift` (`false` default — non-blocking), `skip-label` (`docguard:skip`), `post-comment` (`true`), `summary-json`.
  - Posts or updates **1 single idempotent PR comment** matching `<!-- docguard-pr-comment -->` via `actions/github-script` (and deletes/skips commenting on deterministic No-Op when 0 findings and no prior comment).
  - Least-privilege documentation (`docs/github-action.md`) with copy-pasteable cross-repo workflow YAML.

---

## 3. Non-Goals
- No `ACTN-03` `.patch` export or `ACTN-04` TypeScript `.d.ts` AST diffing in Phase 4 (deferred to Phase 5).
- No hosted GitHub App, webhooks, or backend database.
