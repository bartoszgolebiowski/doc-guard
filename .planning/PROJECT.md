# DocGuard

## What This Is

DocGuard is a deterministic-plus-semantic documentation truth linter for API-first, DevTools, and B2B SaaS engineering teams whose source code and public documentation live in separate repositories. It detects concrete contradictions between public OpenAPI contracts and developer documentation (`.md`, `.mdx`, `llms.txt`) via a zero-infrastructure CLI and (in v1.1) a lightweight GitHub Action.

## Core Value

Catch hard, high-confidence documentation contradictions with zero manual mapping files and zero noise — turning documentation drift into minimal, verifiable fixes before broken examples reach developers or AI coding agents.

## Business Context

- **Customer**: API-first, DevTools, and B2B SaaS companies (Series A–C, 30–150 engineers) on GitHub with a separate central documentation repository; championed by Head of DevRel / Staff Engineers and bought by VP Engineering / CTO.
- **Revenue model**: Direct paid CI pilots (initial $300–500/mo flat per org, no per-seat fees, BYOK inference) validated before any broader platform investment. The paid pilot buys commercial private-repo usage of the maintained engine (OpenAPI + TypeScript contract diffing, zero-config cross-repo auto-discovery, `<5%` FPR guardrails), zero internal maintenance overhead, and founder-led onboarding/tuning on the customer's docs repo.
- **Success metric**: MVP 0 Go/No-Go (audit `>= 15` public API-first projects, uncover `>= 20` human-confirmed real bugs across `>= 50%` of audited projects, achieve `> 30%` merge rate across `>= 10` submitted Trojan Horse fix PRs, and secure `>= 3` paid CI pilot commitments).
- **Strategy notes**: [PRD-docguard.md](../docs/prd/PRD-docguard.md) (broader original vision; `.planning/` defines the active lean scope)

## Requirements

### Validated

(None yet — ship to validate)

### Active

- [ ] Extract deterministic API contract facts from OpenAPI 3.0/3.1 (YAML/JSON) specifications in Full Audit mode (`MVP 0`)
- [ ] Automatically scan `.md`, `.mdx`, and `llms.txt` in a target docs directory and pair OpenAPI facts to exact files and line ranges with zero configuration (`MVP 0`)
- [ ] Semantically verify isolated contract-vs-doc excerpts with strict structured output, `>= 0.85` confidence filtering, and unique-snippet Minimal Diff validation (`MVP 0`)
- [ ] Deliver a local zero-infrastructure CLI (`docguard scan --spec <path> --docs <path>`) outputting an outreach-ready Markdown report with core domain logic decoupled for reuse in `MVP 1` (GitHub Action)

### Out of Scope

- **Full GitHub App SaaS (webhooks, queues, database, web admin panel, Health Score dashboard, self-serve billing, `/docguard pr`/`/docguard defer`, BYOC)** — Explicitly dropped to avoid heavy platform overhead; CI automation is handled via a thin GitHub Action (`MVP 1`)
- **TypeScript AST extraction (`.ts`/`.d.ts`) in MVP 0** — Deferred to `MVP 1` (`v1.1`) after OpenAPI proves detection accuracy; avoids 70% of parsing edge-case complexity before market validation
- **Python (FastAPI/Pydantic), Go, `.env` variables, and CLI flags** — Out of scope; OpenAPI (+ TypeScript in v1.1) delivers the highest signal-to-noise ratio for API-first / DevTools ICPs
- **Full-article AI documentation generation** — Causes PR fatigue and low-trust AI slop; DocGuard only detects concrete contradictions and proposes minimal diffs
- **Per-seat pricing** — Creates adoption friction across engineering organizations and penalizes team growth
- **Mandatory manual mapping files (`docs-map.yaml`)** — Primary failure mode of legacy Docs-as-Code tools; auto-discovery must work zero-config
- **Unconditional auto-push to public documentation** — High risk of prematurely leaking features gated behind feature flags; human review is default
- **Persistent storage of customer source code** — Violates Zero Code Retention requirements; all execution is local or ephemeral inside the customer's CI runner
- **Validating OpenAPI spec accuracy against live runtime/backend code** — DocGuard treats the supplied OpenAPI spec as the authoritative contract source of truth; verifying spec-vs-runtime conformance is handled by API testing tools, not DocGuard
- **Automated multi-version / multi-spec orchestration engine** — In MVP 0, each CLI invocation checks one OpenAPI spec against one `--docs` path (using optional `--exclude` globs for frozen versions/changelogs); multi-spec setups simply run multiple invocations (or matrix jobs in MVP 1 CI)

## Context

- **Cost of Inaction**: Stale docs silently kill self-service PLG onboarding conversion (developers hit `400 Bad Request` on copied examples), break AI coding agents consuming `llms.txt` / MCP (**Agent-Readiness**), inflate L2/L3 DevRel/support escalations, and create SLA risk in Fintech/Enterprise.
- **Buying Committee**: Must win three personas simultaneously — Champion (DevRel/Staff Eng: zero PR spam), Economic Buyer (VP Eng/CTO: far beyond a weekend CI script), and Blocker (InfoSec/Legal: Zero Code Retention, runs locally or inside customer CI).
- **Competitive Moat**: Portal-agnostic (unlike Mintlify/ReadMe/GitBook), zero manual linking or proprietary editors (unlike Swimm/Stepsize), and continuous cross-repo contract checking (unlike single-repo on-demand coding agents).
- **Lean 2-Step Path**:
  1. **MVP 0 (`v1.0` — OpenAPI-Only Validation CLI)**: Full Audit CLI scanning OpenAPI 3.0/3.1 vs `.md`/`.mdx`/`llms.txt` across separate local repo paths to run Trojan Horse outreach on `>= 15` public API-first projects. Every Trojan Horse PR follows strict maintainer-respect hygiene: human-verified, surgical scope (1–3 `HIGH`-severity runtime-breaking fixes, zero prose rewrites), citing the target's own OpenAPI spec as proof, and no pushy sales pitch in the PR body.
  2. **MVP 1 (`v1.1` — Thin CI GitHub Action + Diffing + TypeScript)**: Wrap the same core engine in a lightweight read-only GitHub Action (`base..head` or CI-artifact diffing, 1 idempotent PR comment, non-blocking by default, zero backend infra) to serve and charge the first 3–5 pilot customers, and add TypeScript AST support once OpenAPI is proven. Every paid pilot starts with a Day-1 Baseline Full Audit (proving Week-1 ROI immediately) and emits zero-code metadata run summaries for Day-30 VP Engineering ROI reporting.
- **Shared Core Principle**: The core domain engine (`ContractExtractor`, `DocIndexer`, `DriftVerifier`) must be cleanly separable so MVP 0 CLI and MVP 1 GitHub Action share the exact same business logic without a rewrite.
- **Open Questions for Technical Discussions**: Runtime/shared-core packaging, OpenAPI 3.0/3.1 parsing strategy, Markdown/MDX/`llms.txt` symbol indexing, and LLM provider/structured-output selection.

## Constraints

- **Privacy, Security & LLM Data-Egress Boundary**: Zero Code Retention — DocGuard runs locally or ephemerally inside the customer's CI runner with zero backend database, telemetry, or code persistence. Only minimal isolated snippets (one structured contract fact + `±30` lines of matched doc context — never full repositories or source files) leave the runner to the customer's own BYOK AI inference endpoint, keeping data-retention and no-training guarantees under the customer's existing AI vendor contract. Cross-repo CI runs with least-privilege permissions (`contents: read` on docs repo, comment-only on source PR).
- **Detection Quality**: False Positive Rate < 5%; hard confidence gate >= 0.85; Minimal Diff Guarantee (unique snippet match, no unrelated prose rewrites).
- **Speed & Efficiency**: Fast deterministic filtering before any AI call (0 contract changes = 0 AI calls in MVP 1); PR check execution in MVP 1 targeting P50 < 20s / P95 < 60s.
- **Cost Discipline & FinOps Guardrails**: Minimal token footprint (isolated contract fact + `±30` lines of doc context only), deterministic `--dry-run` preview (zero AI calls) and `--max-checks <N>` verification cap in MVP 0, and Giant-PR guardrail in MVP 1 to prevent runaway AI spend.

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Drop full GitHub App SaaS (`v2.0`) | Eliminates heavy backend/infra/dashboard/billing scope; thin GitHub Action (`v1.1`) delivers CI value with zero server ops | — Pending |
| Start MVP 0 with OpenAPI 3.0/3.1 Full Audit CLI only | Eliminates TypeScript AST edge-case complexity upfront; fastest path to run Trojan Horse outreach and prove <5% FPR | — Pending |
| Defer TypeScript AST & `base..head` diffing to MVP 1 (`v1.1`) | Add PR diffing, GitHub Action, and SDK parsing only after OpenAPI Full Audit proves real bug detection and maintainer PR acceptance | — Pending |
| No per-seat pricing | Removes org-wide rollout friction for paid CI pilots | — Pending |
| Human-in-the-loop review (read-only reporting first) | Prevents premature publication of feature-flagged work and removes permission friction | — Pending |
| Reusable domain engine across CLI and GitHub Action | Prevents rewriting core extraction, indexing, and verification logic between MVP 0 and MVP 1 | — Pending |
| Explicit Contradiction Taxonomy & Non-Contradiction Allowlist | Prevents tutorial false positives (omitted optional params, truncated responses, placeholders, external URLs) and makes `<5%` FPR testable against a golden suite | — Pending |
| BYOK inference + snippets-only LLM data-egress boundary | Satisfies Series A–C InfoSec Zero Code Retention without building a managed AI proxy; keeps retention/no-training terms under the customer's existing AI agreement | — Pending |
| Single-spec per CLI run + optional `--exclude <glob>` flags | Handles versioned docs, changelogs, and auto-generated reference dirs without breaking zero-config simplicity or building a versioning engine | — Pending |

---
*Last updated: 2026-12-12 after 6-iteration Founder-vs-First-Customer stress-test (business-only refinement; zero tech/vendor lock-in)*
