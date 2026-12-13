# Phase 1: OpenAPI Contract Extraction & Zero-Config Doc Discovery - Context

**Gathered:** 2026-12-12
**Status:** Ready for planning (hardened via 6-iteration Stage 1 technical debate; 0 Critical/High blockers)

<domain>
## Phase Boundary

Deterministically extract verifiable API contract facts from OpenAPI 3.0 / 3.1 (YAML/JSON) specifications in Full Audit mode (`SPEC-01`, `SPEC-02`), and automatically scan `.md`, `.mdx`, and `llms.txt` files in a target documentation directory to build an in-memory symbol index and pair OpenAPI facts to exact files and line ranges with zero configuration (`DISC-01`, `DISC-02`).

Semantic AI drift verification (`VERF-01..04`) is Phase 2. CLI formatting, outreach reporting, and Go/No-Go execution (`REPT-01..02`) are Phase 3. OpenAPI `base..head` diffing, GitHub Action, and TypeScript AST (`ACTN-01..04`) are Milestone v1.1 (MVP 1).

</domain>

<decisions>
## Implementation Decisions

### Runtime, Language & Shared Core Packaging
- **D-01:** Use TypeScript (strict mode, ESM, `"type": "module"`) on Node.js (`>= 20`, verified on local `v25.8.1`) with `npm`. Keep runtime dependencies minimal and portable across Windows/macOS/Linux (`yaml` for OpenAPI YAML/JSON parsing, `picomatch` for `--exclude` globs; `vitest` + `typescript` as devDependencies). Build a custom, bounded `$ref` resolver (~150 lines) instead of heavy legacy bundlers so we have 100% control over OpenAPI 3.1, circular `$ref` guards, SSRF blocking, and structured `ExtractionWarning` output.
- **D-02:** Structure as a single lightweight TypeScript package with strict internal boundaries (`src/core/contracts/`, `src/core/docs/`, `src/core/matching/`, `src/cli/`) so `src/core/*` has zero CLI I/O dependencies and can be imported directly by the MVP 1 GitHub Action without monorepo overhead or rewrite.

### OpenAPI 3.0 / 3.1 Parsing & Contract Extraction (`SPEC-01`, `SPEC-02`)
- **D-03:** Support OpenAPI 3.0.x and 3.1.x in YAML and JSON formats. Resolve internal (`#/...`) and local relative file `$ref` pointers with a **visited-pointer cycle guard + max recursion depth (6)** emitting a bounded `{ $circularRef }` marker on cycles. **Block remote `http://`/`https://` `$ref` fetching AND parent-directory path traversal outside `specDir` by default** (zero unexpected network egress / SSRF & local-file-read protection); surface any unresolvable or blocked `$ref` as an explicit structured `ExtractionWarning` rather than silently dropping it. Flatten `allOf` compositions and preserve `oneOf`/`anyOf` variants.
- **D-04:** Model `ContractFact` at the **Operation Contract level** (`METHOD + normalizedPath`) rather than emitting one fact per field (preventing N× LLM-call explosion on a single `curl` block). Each `ContractFact` captures:
  - `operationKey` (`METHOD /path`), `servers` base-path prefixes, and `deprecated` flag
  - Effective `auth` schemes resolved from `components.securitySchemes` (merging root `security` with operation-level overrides, respecting `security: []` as explicitly public/no-auth)
  - Merged `parameters` (PathItem + Operation, with Operation overriding PathItem on `name + in`)
  - `requestBody` and `responses` (status codes + field schemas) normalized across OpenAPI 3.0 & 3.1 (`nullable: true` and `type: ["T", "null"]` unified to `types` + `nullable`; `const` normalized to single-value `enum`), retaining only hard contract assertions (types, required flags, enums, defaults, format/range constraints, deprecations) and stripping all prose-only `description`/`summary`/`example` text.
- **D-05:** Fail fast with typed, actionable `SpecLoadError` exceptions (distinguishing file-not-found, malformed YAML/JSON, unsupported version such as Swagger 2.0, and missing `paths`) before any downstream work begins.

### Documentation Auto-Discovery & Symbol Indexing (`DISC-01`, `DISC-02`)
- **D-06:** Recursively scan `.md`, `.mdx`, `llms.txt`, and `llms-full.txt` files under `--docs <path>` with zero config (using POSIX-normalized relative paths across Windows/macOS/Linux), applying built-in default exclusions (`node_modules/`, `.git/`, `dist/`, `build/`, `**/changelog/**`, `**/changelogs/**`, `**/blog/**`, `CHANGELOG.md`) plus optional repeatable `--exclude <glob>` patterns. Tag `llms.txt` / `llms-full.txt` matches with `isLlmsTxt: true`.
- **D-07:** Parse docs with a **resilient, non-executing, line-aware scanner** (so Mintlify/Docusaurus/Starlight MDX JSX tags never crash parsing, YAML frontmatter is skipped, and 1-based line numbers remain exact even in 10,000-line `llms-full.txt` files). Extract symbols with exact line spans from:
  - Fenced code blocks (` ``` ` / `~~~`): multi-line `curl` commands (joining `\` continuations, resolving `-X`/`--request` or inferring `POST` on `-d`/`--data*`/`-F`, else `GET`), raw HTTP snippets (`POST /path HTTP/1.1`), common HTTP client calls (`fetch(...)`, `axios.<method>(...)`), and JSON payload keys.
  - Inline/prose references: explicit `METHOD /path` mentions and full URLs (ignoring non-API slashes like `and/or`).
- **D-08:** Pair `ContractFact` operations to `DocSymbol` occurrences using deterministic **specificity-ranked path matching**:
  - **External URL filter:** When a documented symbol has an explicit `http(s)://host` and the OpenAPI `servers` list defines concrete hosts, skip clearly third-party domains (while still allowing generic placeholder hosts like `example.com`, `localhost`, `<BASE_URL>`, `$API_URL`).
  - **Prefix & template normalization:** Strip query strings, trailing slashes, and matching `servers` base-path prefixes; match concrete placeholders (`cus_123`, UUIDs, `:id`, `{id}`, `<id>`, `${id}`) against OpenAPI `{param}` segments with **literal-over-parameter specificity** (e.g., `/customers/search` matches `/customers/search` and does NOT falsely pair with `/customers/{id}`).
  - **Method-mismatch capture:** If `path` matches OpenAPI but the documented HTTP `method` does not exist on that path, still emit a high-priority `PATH_MATCH_METHOD_MISMATCH` candidate pair (carrying the valid methods/operations on that path) so Phase 2 catches wrong-method contradictions.
  - **Excerpt windowing:** Slice exact `±30` lines around the matched symbol span (clamped to file boundaries, recording exact `startLine` and `endLine`) so Phase 2 receives isolated context only.
- **D-09:** **Window Coalescing & Deterministic Priority Ranking:** Merge multiple hits for the same `(filePath, operationKey)` within `<= 30` lines into one `CandidatePair` (anchored on the highest-signal symbol) to prevent duplicate LLM calls and duplicate findings. Sort emitted `CandidatePair[]` deterministically by priority (`UNMATCHED_SPEC_ORIGIN_PATH` & `PATH_MATCH_METHOD_MISMATCH` → `EXACT_METHOD_AND_PATH` in code blocks → deprecated operations → inline prose → `PATH_ONLY_MATCH`, tie-broken by `filePath`, `startLine`, `operationKey`) so `--max-checks <N>` always verifies highest-signal candidates first.
- **D-10:** **Removed/Renamed Endpoint Capture (`UNMATCHED_SPEC_ORIGIN_PATH`):** When a documented `curl`/HTTP symbol explicitly matches the spec's own concrete `servers` host (or explicit versioned `servers` base-path prefix + HTTP method) but matches **zero** operations in OpenAPI, emit an `UNMATCHED_SPEC_ORIGIN_PATH` `CandidatePair` attaching up to 5 closest OpenAPI paths (by segment similarity) so Phase 2 can detect removed/renamed endpoints without false-flagging external URLs or generic relative paths.

### the agent's Discretion
- Exact test runner and fixture layout (standard TypeScript testing conventions).
- Internal helper module names inside `src/core/*`.

</decisions>

<specifics>
## Specific Ideas

- Keep dependencies lean and battle-tested so MVP 1 GitHub Action bundling remains fast (<20s P50).
- Phase 1 outputs must be 100% deterministic (zero AI calls in Phase 1).

</specifics>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project Scope & Constraints
- `.planning/PROJECT.md` — Core Value, active MVP 0 vs. MVP 1 scope, Out of Scope list, Privacy/Security/Cost constraints, Key Decisions.
- `.planning/REQUIREMENTS.md` — Authoritative requirement definitions (`SPEC-01`, `SPEC-02`, `DISC-01`, `DISC-02`) and Phase 2 handoff contract (`VERF-01`, `VERF-02`).
- `.planning/ROADMAP.md` — Phase 1 goal, requirements mapping, and observable success criteria.

### Background Reference
- `docs/prd/PRD-docguard.md` — Broader original product vision and domain terminology (superseded by `.planning/` where lean scope differs).

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- Greenfield repository — no application source code exists yet.

### Established Patterns
- None yet; Phase 1 establishes the core domain types, testing conventions, and `src/core` boundary.

### Integration Points
- Phase 1 produces `ContractFact[]`, `DocIndex`, and `CandidatePair[]` (each carrying an isolated contract fact + `±30` line doc excerpt and metadata) consumed directly by Phase 2 (`DriftVerifier`) and Phase 3 (`CLI` / `--dry-run`).

</code_context>

<deferred>
## Deferred Ideas

- OpenAPI `base..head` and `--base-spec`/`--head-spec` diffing — Milestone v1.1 (`ACTN-01`)
- TypeScript `.ts`/`.d.ts` AST extraction — Milestone v1.1 (`ACTN-04`)
- Inline `<!-- docguard-ignore -->` comment suppression — Milestone v1.1 (`ACTN-02`)
- Semantic LLM drift verification & Minimal Diff post-processing — Phase 2 (`VERF-01..04`)

</deferred>

---

*Phase: 01-openapi-extraction-doc-discovery*
*Context gathered: 2026-12-12*
