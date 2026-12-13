# Requirements: DocGuard

**Defined:** 2026-12-12
**Core Value:** Catch hard, high-confidence documentation contradictions with zero manual mapping files and zero noise — turning documentation drift into minimal, verifiable fixes before broken examples reach developers or AI coding agents.

## v1 Requirements (MVP 0: OpenAPI-Only Validation CLI)

Lean scope for Milestone v1.0 (**MVP 0: OpenAPI-Only Validation CLI**). Designed to validate core drift-detection accuracy and run the Trojan Horse outreach campaign in 1–2 weeks before investing in TypeScript AST or SaaS infrastructure. Every requirement maps to `.planning/ROADMAP.md`.

### OpenAPI Contract Extraction

- [ ] **SPEC-01**: Operator can load and parse an OpenAPI 3.0 / 3.1 (YAML/JSON) specification in Full Audit mode—resolving internal/external `$ref` pointers, flattening `allOf` compositions (and preserving `oneOf`/`anyOf` variants), and capturing `servers` base-path prefixes—into structured API contract facts (normalized HTTP path templates, methods, query/path/body parameters, required flags, field types/enums, response status codes, auth headers, and deprecations); invalid/unsupported specs (e.g., Swagger 2.0 or malformed files) fail fast with a clear actionable error before any AI calls, and unresolvable `$ref`s are surfaced explicitly rather than silently dropped
- [ ] **SPEC-02**: Extracted API contract facts exclude non-contract noise (descriptions/prose-only metadata) so only verifiable, hard contract assertions enter documentation matching

### Documentation Auto-Discovery

- [ ] **DISC-01**: System automatically scans a target documentation directory's `.md`, `.mdx`, and `llms.txt` files with zero configuration (no manual `docs-map.yaml`, no `.docguard.json`, and no versioning engine — operator passes independent `--spec <path>` and `--docs <path>` local paths directly for cross-repo audits), applying sensible default exclusions (`node_modules/`, `.git/`, `dist/`, `build/`, `**/changelog/**`, `**/blog/**`, `CHANGELOG.md`) and supporting optional repeatable `--exclude <glob>` CLI flags to skip frozen API versions (e.g., `docs/v1/**`) or auto-generated API reference directories
- [ ] **DISC-02**: System builds an in-memory symbol index extracting HTTP URL paths, methods, `curl` examples, JSON keys, and code blocks, pairing OpenAPI contract facts to exact documentation files and line ranges—accounting for `servers` base-path prefixes and concrete path-parameter placeholders (e.g., `/v2/customers/cus_123` or `/customers/:id` matching `/customers/{id}`)

### Semantic Drift Verification

- [ ] **VERF-01**: Semantic verifier evaluates only an isolated OpenAPI contract fact paired with the matched documentation excerpt (`±30` lines of surrounding context), explicitly enforcing a **Non-Contradiction Allowlist** (must NOT flag: omitted optional parameters, partial/truncated response snippets, illustrative placeholder values like `sk_test_123`/`cus_123`/`<YOUR_API_KEY>`, OpenAPI endpoints simply unmentioned in a guide, conceptual prose without concrete contract claims, or third-party/external URLs outside the spec's API surface)
- [ ] **VERF-02**: Verification output conforms to a strict structured contract: `is_contradiction` (boolean), `category` (wrong method, removed/renamed path, missing required param in complete request, renamed/removed field, incompatible type/enum, wrong auth header/scheme, wrong status code, undocumented deprecation, contradicted constraint/default), `severity` (`HIGH` = breaks runtime request/integration, `MEDIUM` = deprecated usage or contradicted constraint/default, `LOW` = minor explicit format contradiction), `confidence` (`0.0–1.0`), `contract_citation` (exact OpenAPI `METHOD /path` and parameter/field/status), `explanation` (max 2 sentences), and suggested replacement (`original_snippet`, `replacement_snippet`)
- [ ] **VERF-03**: Hard confidence gate automatically discards any finding with `confidence < 0.85` to achieve `< 5%` False Positive Rate (`>= 95%` precision: `false_positives / total_emitted_findings < 0.05`), verified against a human-labeled golden validation suite containing both real/seeded contradictions and adversarial non-contradictions from the Allowlist
- [ ] **VERF-04**: Post-processing Minimal Diff check verifies that `original_snippet` occurs exactly once in the target file and does not delete unrelated sections; if validation fails, the system reports the contradiction explanation without emitting a broken snippet

### Local CLI & Outreach Reporting

- [ ] **REPT-01**: CLI runs locally (`docguard scan --spec <path> --docs <path>`) with zero persistent infrastructure, no database, and no UI, supporting `--dry-run` (deterministic extraction + discovery with zero AI calls to preview candidate-pair volume) and `--max-checks <N>` (cost/budget cap reporting any skipped pairs), handling individual AI-call failures gracefully without aborting completed findings (reporting errored/unverified counts), returning explicit deterministic exit codes (distinguishing clean, drift-found, and fatal input/runtime error), and outputting a human-readable Markdown drift report ready for 60-second engineering verification and Trojan Horse outreach—containing a top-level scan summary (files scanned, facts extracted, candidate pairs checked/capped/errored, confirmed findings by severity, filtered `< 0.85` count) and findings ordered by severity / grouped by file (tagging `llms.txt` as Agent-Readiness) with exact file/line range, OpenAPI `contract_citation`, category, severity, confidence, explanation, and fenced before/after minimal diff preview
- [ ] **REPT-02**: Core domain modules (`ContractExtractor`, `DocIndexer`, `DriftVerifier`) are cleanly decoupled from CLI I/O so they can be reused directly in MVP 1 (GitHub Action) without rewriting business logic

## v1.1 Requirements (MVP 1: Thin CI GitHub Action & TypeScript)

Deferred to Milestone v1.1 (**MVP 1**), unlocked after MVP 0 proves real bug detection and maintainer PR acceptance on public API-first projects. Enables paid CI pilots without any backend infrastructure.

- **ACTN-01**: OpenAPI diffing—supporting both git-tracked commit ranges (`base..head`) and CI-generated spec artifact pairs (`--base-spec` vs. `--head-spec`)—classified into `ENDPOINT_REMOVED`, `ENDPOINT_ADDED`, `PARAM_CHANGED`, `SCHEMA_FIELD_MODIFIED`, `RESPONSE_CODE_CHANGED`, `AUTH_CHANGED`, `DEPRECATED`, each tagged `BREAKING` or `NON_BREAKING`
- **ACTN-02**: Lightweight read-only GitHub Action wrapping the shared CLI engine on pull requests with least-privilege permissions (`contents: read` on docs repo, comment-only on source PR) and BYOK inference: non-blocking informational mode by default (optional PR label bypass for feature-flagged changes and inline `<!-- docguard-ignore -->` marker in docs for recurring false-positive suppression), deterministic No-Op (0 contract changes = 0 AI calls, 0 comments), Giant-PR guardrail (skips full AI verification above a configurable contract-change threshold), a single idempotent PR comment with affected doc files and inline diff previews, and an optional zero-code JSON run-summary metadata artifact for Day-30 pilot ROI reporting (zero backend database or webhooks)
- **ACTN-03**: Optional `.patch` file export cleanly grouping multi-file fixes for the target documentation repository
- **ACTN-04**: TypeScript `.ts` / `.d.ts` exported public-surface AST diffing (functions, classes, public methods, interfaces, types, enums) with hard noise filtering (`*.test.ts`, `*.spec.ts`, `__mocks__/`, `dist/`, comments/whitespace, internal body-only edits)

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
|---------|--------|
| Full GitHub App SaaS (webhooks, queues, database, web admin panel, Health Score dashboard, self-serve billing, `/docguard pr`/`/docguard defer`, BYOC) | Explicitly dropped to keep the product lean and zero-ops; CI automation is served via a thin GitHub Action (`v1.1`) |
| Python (FastAPI/Pydantic), Go, `.env` variables, CLI flags | Out of scope; OpenAPI (+ TypeScript in v1.1) delivers the highest signal-to-noise ratio for the initial API-first / DevTools ICP |
| Full-article AI documentation generation | Produces low-trust AI slop and PR fatigue; DocGuard is strictly a truth linter and minimal-diff fixer |
| Per-seat pricing model | Creates friction against org-wide rollout and penalizes engineering team growth |
| Mandatory manual mapping files (`docs-map.yaml`) | High maintenance burden and primary failure mode of competing Docs-as-Code tools |
| Unconditional auto-push to public documentation | Risks leaking unreleased features hidden behind feature flags; human review is default |
| Persistent storage of customer source code | Violates Zero Code Retention; all processing is local or ephemeral in customer CI |
| Semantic drift detection on purely descriptive prose without code symbols | Explicitly accepted False Negative in MVP to guarantee False Positive Rate < 5% |
| Validating OpenAPI spec accuracy against live runtime/backend code | DocGuard treats the provided OpenAPI spec as the authoritative source of truth; runtime-vs-spec conformance belongs to API testing tools |
| Automated multi-version / multi-spec orchestration engine | Single-spec per invocation + optional `--exclude <glob>` flags (and CI matrix jobs in v1.1) cover multi-spec/versioned repos without configuration complexity |

## Traceability

Which phases in `.planning/ROADMAP.md` cover which v1.0 (MVP 0) requirements.

| Requirement | Phase | Status |
|-------------|-------|--------|
| SPEC-01 | Phase 1 | Pending |
| SPEC-02 | Phase 1 | Pending |
| DISC-01 | Phase 1 | Pending |
| DISC-02 | Phase 1 | Pending |
| VERF-01 | Phase 2 | Pending |
| VERF-02 | Phase 2 | Pending |
| VERF-03 | Phase 2 | Pending |
| VERF-04 | Phase 2 | Pending |
| REPT-01 | Phase 3 | Pending |
| REPT-02 | Phase 3 | Pending |

**Coverage:**
- v1.0 (MVP 0) requirements: 10 total
- Mapped to phases: 10
- Unmapped: 0

---
*Requirements defined: 2026-12-12*
*Last updated: 2026-12-12 after 6-iteration Founder-vs-First-Customer stress-test*
