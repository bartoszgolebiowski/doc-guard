# Roadmap: DocGuard

## Overview

DocGuard follows a lean, two-milestone path focused on zero-infrastructure developer tooling:
1. **Milestone v1.0 (MVP 0 — OpenAPI-Only Validation CLI):** Proves high-precision drift detection on OpenAPI 3.0/3.1 vs. `.md`/`.mdx`/`llms.txt` in Full Audit mode and runs the Trojan Horse outreach campaign on `>= 15` public API-first projects.
2. **Milestone v1.1 (MVP 1 — Thin CI GitHub Action & TypeScript):** Wraps the same core engine in a lightweight read-only GitHub Action (`base..head` or CI-artifact diffing, 1 idempotent PR comment, non-blocking default + zero-backend suppression + ROI metadata summary, zero backend infra) to serve the first 3–5 paid pilots, and adds TypeScript AST support.

The phases below define **Milestone v1.0 (MVP 0)** at the business-capability level — implementation plans remain `TBD` until technical discussions are completed.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned Milestone v1.0 (MVP 0) business work
- Decimal phases (e.g., 1.1): Urgent insertions (marked with INSERTED)

- [x] **Phase 1: OpenAPI Contract Extraction & Zero-Config Doc Discovery** - Parse OpenAPI 3.0/3.1 into verifiable API facts and auto-pair them to exact `.md`/`.mdx`/`llms.txt` excerpts.
- [x] **Phase 2: Semantic Drift Verification & Minimal Diff Guardrails** - Verify isolated candidate excerpts with strict structured output, `>= 0.85` confidence gating, and unique-snippet safety checks.
- [ ] **Phase 3: Local CLI, Outreach Report & Trojan Horse Validation Gate** - CLI & reporting code complete (`03-01`); ready for human-in-the-loop Go/No-Go Trojan Horse outreach gate.

## Phase Details

### Phase 1: OpenAPI Contract Extraction & Zero-Config Doc Discovery
**Goal**: Deterministically extract verifiable API contract facts from OpenAPI 3.0/3.1 (YAML/JSON) and automatically pair them to exact file/line excerpts in `.md`, `.mdx`, and `llms.txt` with zero configuration.
**Depends on**: Nothing (first phase)
**Requirements**: [SPEC-01, SPEC-02, DISC-01, DISC-02]
**Success Criteria** (what must be TRUE):
  1. Loading a real-world OpenAPI 3.0/3.1 (YAML/JSON) spec—including `$ref` pointers, `allOf`/`oneOf`/`anyOf` schemas, and `servers` base paths—produces structured contract facts covering normalized HTTP path templates, methods, parameters, required flags, field types/enums, status codes, auth headers, and deprecations without prose noise.
  2. Pointing DocGuard at any Markdown/MDX documentation directory (including `llms.txt`, even in a separate local repo path) builds an in-memory symbol index with sensible default exclusions (`node_modules/`, `.git/`, changelogs, blogs) plus optional `--exclude <glob>` flags for frozen versions or auto-generated reference dirs, and pairs OpenAPI facts to specific files and line ranges (normalizing `servers` prefixes and concrete path placeholders like `/v2/customers/cus_123`) without any `docs-map.yaml` or `.docguard.json`.
**Plans**: 3 plans (`01-01-PLAN.md`, `01-02-PLAN.md`, `01-03-PLAN.md` in `.planning/phases/01-openapi-extraction-doc-discovery/`) — ready for `/gsd-execute-phase 1`

### Phase 2: Semantic Drift Verification & Minimal Diff Guardrails
**Goal**: Verify only isolated candidate doc excerpts for hard contradictions, enforcing `< 5%` False Positive Rate and guaranteeing safe, minimal suggested replacements.
**Depends on**: Phase 1
**Requirements**: [VERF-01, VERF-02, VERF-03, VERF-04]
**Success Criteria** (what must be TRUE):
  1. Each verification evaluates only one isolated OpenAPI fact plus `±30` lines of surrounding documentation context, enforces the Non-Contradiction Allowlist (ignoring omitted optional fields, truncated responses, illustrative placeholders, unmentioned endpoints, and external URLs), and returns a schema-valid structured verdict (`is_contradiction`, `category`, `severity` mapped to runtime impact, `confidence`, `contract_citation`, `explanation` <= 2 sentences, `original_snippet`, `replacement_snippet`).
  2. Findings below `0.85` confidence are automatically discarded, achieving `< 5%` False Positive Rate (`>= 95%` precision) on a human-labeled golden validation suite covering both hard contradictions and adversarial Allowlist non-contradictions.
  3. Post-processing rejects any suggested replacement whose `original_snippet` is non-unique or removes unrelated prose, falling back cleanly to reporting the explanation without a broken snippet.
**Plans**: TBD (pending technical discussions)

### Phase 3: Local CLI, Outreach Report & Trojan Horse Validation Gate
**Goal**: Package the decoupled domain engine into a zero-infrastructure local CLI (`docguard scan --spec <path> --docs <path>`) outputting outreach-ready Markdown reports, and pass the Trojan Horse market validation gate.
**Depends on**: Phase 2
**Requirements**: [REPT-01, REPT-02]
**Success Criteria** (what must be TRUE):
  1. Running `docguard scan --spec <path> --docs <path>` locally supports `--dry-run` (zero AI calls) and `--max-checks <N>` cost capping, fails fast on invalid/unsupported specs, degrades gracefully on single-check AI errors, returns deterministic exit codes (clean vs. drift-found vs. fatal error), and produces a verifiable Markdown drift report (scan summary header + severity-ordered, file-grouped findings with exact file/line ranges, OpenAPI `contract_citation`, category/severity/confidence, explanation, and fenced before/after minimal diff previews) suitable for 60-second human review and personalized Trojan Horse outreach without requiring a database, web UI, or cloud setup.
  2. Core domain modules (`ContractExtractor`, `DocIndexer`, `DriftVerifier`) are decoupled from CLI I/O so they can directly power MVP 1 (GitHub Action).
  3. **MVP 0 Go/No-Go Market Gate**: Auditing `>= 15` public API-first / DevTools projects uncovers `>= 20` human-confirmed real documentation bugs (real errors in `>= 50%` of audited projects), achieves `> 30%` acceptance/merge rate across `>= 10` submitted human-verified Trojan Horse fix PRs (strictly scoped to 1–3 `HIGH`-severity minimal-diff fixes citing the target's own OpenAPI spec with zero prose rewrites), and secures `>= 3` Engineering/DevRel paid CI pilot commitments.
**Plans**: TBD (pending technical discussions)

---

## Next Milestone (Deferred Pending MVP 0 Gate)

### Milestone v1.1 (MVP 1): Thin CI GitHub Action & TypeScript
Unlocked after MVP 0 passes the Trojan Horse gate. Delivers `ACTN-01..04` from `.planning/REQUIREMENTS.md`: OpenAPI git-range (`base..head`) and CI-artifact (`--base-spec` vs. `--head-spec`) diffing (`BREAKING`/`NON_BREAKING`), a lightweight read-only GitHub Action posting 1 idempotent PR comment with least-privilege scopes, deterministic No-Op, Giant-PR guardrail, zero-backend suppression (`docguard:skip` / `<!-- docguard-ignore -->`), and zero-code ROI summary metadata (enabling paid pilots with zero backend infra), optional `.patch` export, and TypeScript `.ts`/`.d.ts` AST diffing.

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. OpenAPI Contract Extraction & Zero-Config Doc Discovery | 3/3 | Complete | 2026-12-12 |
| 2. Semantic Drift Verification & Minimal Diff Guardrails | 2/2 | Complete | 2026-12-12 |
| 3. Local CLI, Outreach Report & Trojan Horse Validation Gate | 1/1 (Code Complete) | Ready for Human Outreach Gate | - |
