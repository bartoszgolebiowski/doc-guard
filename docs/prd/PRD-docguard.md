# PRD v1.1: DocGuard — CI/CD Truth Linter for Developer Documentation

**Status:** Business Requirements Baseline (pre-technical discussion)  
**Version:** 1.1  
**Delivery Model:** Phase 1 (Validation CLI) → Phase 2 (GitHub App SaaS) → Phase 3 (Expanded Ecosystems)  
**Last Updated:** 2026-12-12

---

## 1. Product Vision & Business Context

### 1.1. The Problem & Cost of Inaction

In API-first, DevTools, and B2B SaaS companies, source code and public developer documentation typically live in separate repositories. As endpoints, request/response schemas, and SDK interfaces evolve, public documentation drifts out of sync (**documentation drift**). Attempts to solve this with full-article AI documentation generators create **PR fatigue** (floods of ignored pull requests) and **AI slop** (verbose, low-trust prose).

Public documentation is not an administrative cost — it is the primary self-service Product-Led Growth (PLG) conversion funnel. Documentation drift produces four measurable business losses:

1. **Onboarding Conversion Drop (Time-to-First-Hello-World):** Developers evaluating a new API copy a `curl` or SDK snippet from docs, hit a `400 Bad Request` due to a stale parameter or schema name, and silently abandon integration without opening a support ticket.
2. **Broken AI-Agent Integrations (Agent-Readiness):** Developers increasingly integrate third-party APIs via AI coding agents that consume documentation through `llms.txt` or protocol endpoints (e.g., MCP). Stale contracts cause agents to generate broken integration code, directly hurting product adoption.
3. **L2/L3 Support Escalation Cost:** DevRel and product engineering teams lose hours diagnosing customer issues rooted solely in undocumented API or SDK changes.
4. **Reputational & Contractual SLA Risk:** In Fintech and B2B Enterprise environments, undocumented breaking changes violate integration SLAs with partners.

### 1.2. The Solution

**DocGuard** is a deterministic-plus-semantic documentation regression detector operating on a **Shift-Left** model. Instead of rewriting prose for humans, DocGuard:

1. Extracts hard public contract changes from source code (starting with OpenAPI specifications and TypeScript public surfaces).
2. Automatically discovers affected documentation targets across a central documentation repository (`.md`, `.mdx`, `llms.txt`) without requiring manually maintained mapping files.
3. Verifies concrete contradictions (outdated `curl` examples, removed JSON fields, changed types, renamed SDK parameters) with strict confidence thresholds and minimal-diff guarantees.
4. Surfaces actionable feedback directly in the developer's pull request workflow and offers an explicit, one-step atomic fix PR in the documentation repository.

### 1.3. Ideal Customer Profile (ICP)

- **Segment:** API-first, DevTools, and B2B SaaS companies at Series A–C stage (30–150 engineers).
- **Environment:** GitHub-based engineering workflow with a separate central repository for public documentation (Markdown/MDX, e.g., Mintlify, ReadMe, Docusaurus, Astro Starlight).
- **Primary Buyers:** Head of Engineering, VP Engineering, CTO, Head of DevRel.

### 1.4. Buying Committee & Objection Handling

| Role | Primary KPI / Goal | Typical Objection | Product Answer / Proof Point |
|------|--------------------|-------------------|------------------------------|
| **Champion** (Head of DevRel / Staff Engineer) | Fast API adoption; fewer repetitive support/Discord questions | *"Another noisy bot that spams PRs and annoys engineers."* | Deterministic contract filtering: no contract changes = zero comments. Only high-confidence contradictions (`>= 0.85`) are reported. |
| **Economic Buyer** (VP Engineering / CTO) | High shipping velocity without hiring another Technical Writer | *"My team could build a CI script for this in a weekend."* | Naive diff scripts hallucinate and require manual file mapping. DocGuard delivers contract-aware parsing, cross-repo auto-discovery, Documentation Health Score, and zero maintenance overhead. |
| **Blocker** (InfoSec / Legal) | Zero source-code leakage; no AI model training on proprietary IP | *"We will not send private source code to an external SaaS."* | Strict **Zero Code Retention** (ephemeral processing only), contractual no-training guarantees, and an Enterprise Bring-Your-Own-Cloud/AI-Account option. |

### 1.5. Competitive Positioning & Moat

| Competitor Category | Examples | Where They Fall Short | DocGuard Advantage |
|---------------------|----------|-----------------------|--------------------|
| **Documentation Portals** | Mintlify, ReadMe, GitBook | AI features focus on prose generation and search chatbots; weak at deep multi-repo code analysis (backend + SDKs). | Portal-agnostic (works on plain Markdown/MDX & `llms.txt`) and operates Shift-Left inside source code PRs before merge. |
| **Docs-as-Code Tools** | Swimm, Stepsize | Require manual code-to-doc linking and migration into proprietary editors. | Zero manual mapping (Auto-Discovery) and zero vendor lock-in — docs stay natively in the customer's Git repository. |
| **Coding Agents** | GitHub Copilot, Claude Code | On-demand and single-repository focused; no continuous monitoring of many code repos → one central docs repo. | Continuous automated cross-repo governance with organization-wide quality metrics over time. |

---

## 2. Business Model, Packaging & Go-To-Market

### 2.1. Pricing & Packaging Principles

**Core Commercial Decision:** **No per-seat pricing.** Per-seat pricing creates friction against organization-wide rollout and penalizes growing engineering teams. Pricing scales by **architectural footprint** (number of monitored repositories and verified PRs).

| Plan | Indicative Price | Scope & Limits | Security & Deployment Model |
|------|------------------|----------------|-----------------------------|
| **Free / OSS** | $0 / mo | Public open-source repositories, up to 100 PR analyses/mo, read-only mode (comments only). | Managed AI inference (shared pool). |
| **Pro (PLG)** | $299 / mo | Up to 5 source repos + 1 docs repo, up to 1,000 analyses/mo, atomic PR creation (`/docguard pr`), Health Score dashboard. | Managed AI inference, Zero Code Retention. |
| **Scale** | $699 / mo | Up to 20 repos, unlimited analyses, multi-version docs (`v1`/`v2`), CSV/PDF audit reports, Slack notifications, priority processing. | Managed AI inference with dedicated capacity/limits. |
| **Enterprise** | From $1,500 / mo | Unlimited repos, SLA, self-hosted GitHub Enterprise Server support, permission audit. | Bring-Your-Own-Cloud / customer-owned AI account option. |

### 2.2. Go-To-Market (GTM) & Retention Strategy

- **Acquisition — Trojan Horse (Phase 1):** Use the local CLI to scan public SDK and documentation repositories of ICP companies (Series A–C DevTools). Send a personalized drift report or open a small, high-value PR fixing 3–5 real documentation bugs.
- **Conversion — 5-Minute Aha! Moment (Phase 2):** Offer a free one-time read-only audit immediately upon GitHub App installation. Within 5 minutes, before entering a credit card, the customer sees their **Documentation Health Score** and concrete discrepancies in their live docs.
- **Expansion — Land & Expand:** Customers start with one core API repository. After catching initial regressions, they attach additional SDK repositories and upgrade tiers.
- **Retention:** The Documentation Health Score dashboard plus a monthly executive email summary for VP Engineering (e.g., *"This month DocGuard blocked 14 documentation regressions and saved ~28 engineering hours"*) provides hard ROI justification at renewal.

---

## 3. Phasing Strategy & Contract Scope

### 3.1. Delivery Roadmap

| Dimension | Phase 1: Validation CLI (v1) | Phase 2: GitHub App SaaS (v2) |
|-----------|------------------------------|-------------------------------|
| **Objective** | Prove detection accuracy on 20 OSS/DevTools projects and win the first 3–5 pilot customers (GTM Trojan Horse). | Automated CI/CD check in developer PRs with subscription monetization. |
| **Interface** | Local CLI (`docguard scan`). No database, no web UI. | GitHub App (PR comments + slash commands like `/docguard pr`, `/docguard defer`, `/docguard ignore`) + lightweight web admin & Health Score dashboard. |
| **AI Provisioning** | Customer/operator-supplied credentials (BYOK). | Managed SaaS inference (for 5-minute onboarding) + Enterprise BYO-cloud/AI-account option. |
| **Transition Gate** | >= 30 confirmed real bugs across 20 projects, > 30% Trojan Horse PR acceptance, >= 3 paid pilot commitments. | 3–5 paying pilot deployments ($300–500/mo initial pilot pricing) transitioning to standard tiers. |

### 3.2. Initial Contract Scope (MVP)

To maximize signal-to-noise ratio in API-first / DevTools companies, v1 and v2 focus on two high-signal contract formats:

1. **OpenAPI 3.0 / 3.1 (YAML / JSON):** Deterministic contract representation covering HTTP paths, methods, query/path/body parameters, request/response schemas, status codes, authentication requirements, and deprecations.
2. **TypeScript Public Surface (`.ts` / `.d.ts`):** Dominant language for public SDKs, client libraries, and modern backends — covering exported functions, classes, public methods, interfaces, types, enums, and union types.

**Explicitly Deferred to Phase 3 (Out of Scope for v1/v2):** Python (FastAPI/Pydantic), Go, `.env` environment variables, and CLI flags.

### 3.3. Shared Core Engine Principle

Core domain capabilities (Contract Extraction, Documentation Indexing, and Semantic Drift Verification) must be designed so the same core business logic powers both Phase 1 (local CLI) and Phase 2 (SaaS), avoiding a rewrite between market validation and commercialization.

---

## 4. Business Functional Requirements

### 4.1. Module 1: Contract Extraction (`ContractExtractor`)

- **OpenAPI Diffing:** Parse base and head versions of OpenAPI 3.0/3.1 (YAML/JSON) and classify changes into: `ENDPOINT_REMOVED`, `ENDPOINT_ADDED`, `PARAM_CHANGED`, `SCHEMA_FIELD_MODIFIED`, `RESPONSE_CODE_CHANGED`, `AUTH_CHANGED`, `DEPRECATED`.
- **TypeScript Public Surface Diffing:** Analyze exported symbols (functions, classes, public methods, interfaces, types, enums) in `.ts`/`.d.ts` files. Internal implementation edits that do not alter public input/output signatures must be ignored.
- **Breaking vs. Non-Breaking Classification:** Tag every contract change as `BREAKING` (e.g., removed field, incompatible type change) or `NON_BREAKING` (e.g., added optional field) so organizations can filter alerts and enforcement gates.
- **Hard Noise Filtering:** Deterministically exclude non-contract changes before any AI invocation using default and configurable patterns (test files `*.test.ts`/`*.spec.ts`, mocks, build outputs, formatting, comments, whitespace, non-exported internals).
- **Flexible Input Modes:** Support commit-range diffs (`base..head`), full-repository audits (for Trojan Horse validation), and CI-generated OpenAPI artifacts (when specs are generated in CI rather than committed to git).

### 4.2. Module 2: Documentation Auto-Discovery & Indexing (`DocIndexer`)

- **Zero-Config Discovery:** Automatically scan `.md`, `.mdx`, and `llms.txt` files in the documentation repository, indexing symbols (URL paths, SDK method names, parameter names, `curl`/TS/JS/JSON code blocks) mapped to exact file paths and line ranges without requiring a manual `docs-map.yaml`.
- **Incremental Index Updates (Phase 2):** Pushing to the default branch of the documentation repository re-indexes only changed files rather than the entire repository.
- **Documentation Versioning:** Allow scoping active documentation directories (e.g., `docs/v2/**`) so frozen archive versions (`docs/v1/**`) do not trigger false drift alerts.
- **Optional Override File:** Support an optional lightweight `.docguard.json` in the documentation repository for custom directory exclusions or domain aliases, while remaining fully operational without it.

### 4.3. Module 3: Semantic Drift Verification (`DriftVerifier`)

- **Isolated Context Verification:** Provide the semantic verifier only the structured contract change and the matched documentation excerpt (`±30` lines of surrounding context).
- **Strict Structured Verdict:** Every verification result must conform to a strict schema: `is_contradiction` (boolean), `severity` (`HIGH` | `MEDIUM` | `LOW`), `confidence` (`0.0–1.0`), `explanation` (max 2 sentences), and `patch` (`original_snippet`, `replacement_snippet`).
- **Hard Confidence Threshold:** Automatically discard findings with `confidence < 0.85` (configurable upward by admins in Phase 2).
- **Minimal Diff Guarantee:** Post-processing validation must verify that `original_snippet` appears exactly once in the target file and that the replacement does not delete unrelated sections. If patch validation fails, report the contradiction explanation without emitting a broken patch.
- **False Positive Feedback Loop (Phase 2):** Allow developers to flag false alarms directly from PR comments (`/docguard ignore <id> --reason="..."`), logging only rule metadata (never customer source code) to continuously improve detection quality.

### 4.4. Module 4: Reporting (Phase 1) & PR Workflow Governance (Phase 2)

- **Phase 1 — Outreach Reporting & Patch Export:** Generate a clean Markdown drift report suitable for cold outreach and an optional `.patch` file applicable to the documentation repository, runnable locally with zero infrastructure.
- **Phase 2 — Zero-Config 5-Minute Onboarding:** Install GitHub App on an organization (starting in read-only mode on the docs repo to maximize trust, with write permissions as an opt-in second step), pair `[Source Repos] -> [Central Docs Repo]`, and run an initial baseline audit.
- **Phase 2 — Fast Deterministic No-Op:** PRs with no public contract changes must finish deterministically with zero AI cost and zero PR comments.
- **Phase 2 — Single Idempotent PR Comment:** Subsequent commits on the same PR update the single existing bot comment rather than posting new ones. If the developer fixes or reverts the drift, the comment updates to an "All consistent" status. When many files are affected, collapse the file list for readability.
- **Phase 2 — Soft vs. Hard Enforcement Gates:** Administrators can configure the PR check status as `neutral` (default, informational, non-blocking) or `failure` on `BREAKING` changes (blocking merge via branch protection until `/docguard pr` or `/docguard ignore` is invoked).
- **Phase 2 — Atomic Documentation PR (`/docguard pr`):** Upon developer confirmation (or optional auto-trigger on merge to main), create one small atomic PR in the central documentation repository grouping all affected doc files, linking back to the source PR, and respecting native `CODEOWNERS` reviewer assignment.
- **Phase 2 — Feature-Flag Deferral (`/docguard defer`):** Allow developers to create a **Draft PR** in the documentation repository instead of a ready-to-merge PR, preventing premature publication of features gated behind feature flags.

### 4.5. Module 5: Administration, Billing & Compliance Audit (Phase 2)

- **Admin Configuration Panel:** Lightweight web panel to manage source-to-docs pairings, toggle Read-Only vs. PR-Ready mode, and configure confidence thresholds and gate behavior.
- **Documentation Health Score Dashboard:** Display percentage of verified symbols without drift, historical trend, monthly blocked regressions, synced PR history, and prioritized open drifts — plus a monthly executive email digest.
- **Self-Serve Billing & Plan Limits:** Subscription checkout, customer portal, and plan limit enforcement (monitored repos, monthly analyses) with a soft warning at 80% utilization.
- **Compliance Audit Trail Export:** Exportable report (CSV/JSON) for any date range containing date, source PR, detected drift, linked merged docs PR, and approver.

---

## 5. Non-Functional Business Constraints & FinOps

### 5.1. Security & Privacy (Zero Trust)

- **Zero Code Retention:** Customer source code and documentation file contents must only exist transiently in memory/ephemeral execution storage during analysis. Customer code must never be persisted in databases, object storage, logs, or metrics.
- **Cryptographic Request Verification:** Every incoming VCS webhook must be cryptographically verified before processing.
- **Strict Tenant Isolation:** All persisted metadata (configuration, symbol index, PR history, usage counters) must be strictly isolated per customer installation.
- **Least Privilege & Secret Hygiene:** Short-lived installation credentials, least-privilege execution scopes, and zero hardcoded or plaintext environment secrets.
- **Immediate Cleanup on Revocation:** Removing repository access must immediately purge that repository's indexed symbols.

### 5.2. Performance, Reliability & Guardrails

- **Webhook Acknowledgment:** Under 500 ms.
- **End-to-End PR Analysis Latency:** P50 < 20 seconds, P95 < 60 seconds (average < 30 seconds) from push to PR comment.
- **Rapid-Push Debouncing:** Multiple rapid commits on the same PR must cancel stale in-flight runs or evaluate only the latest commit head to avoid wasted AI spend and API rate-limit exhaustion.
- **Giant-PR Guardrail:** If a PR modifies more than 100 contract files (e.g., mass merge or generated code dump), skip full AI verification and post a concise prompt requesting a scoped/selective scan.
- **External Fault Tolerance:** Resilient retry with backoff and dead-letter handling for upstream VCS rate limits (`429`) and AI provider throttling.

### 5.3. Quality & Unit Economics (FinOps)

- **False Positive Rate:** < 5% (prefer missing ambiguous prose changes over raising false alarms).
- **Minimal Diff Constraint:** Proposed patches must never rewrite paragraphs unrelated to the changed contract symbol.
- **Unit Economics & Gross Margin:** > 70% of PRs do not touch public contracts and are filtered deterministically at near-zero cost. Target **Gross Margin > 90%** across paid tiers.
- **Denial-of-Wallet Protection:** Enforce hard monthly per-tenant AI usage limits; when exceeded, pause AI verification while preserving deterministic contract-change alerts.
- **Tiered Verification Cost Strategy:** Use lower-cost screening for simple checks and reserve higher-capability verification for complex documentation patches.

---

## 6. Critical Edge Cases

| Edge Case | Expected Business Behavior |
|-----------|----------------------------|
| **OpenAPI spec is generated only in CI** (not committed in git) | Provide a CI integration step (e.g., GitHub Action) that submits the generated contract artifact/diff to DocGuard instead of reading from git. |
| **Developer runs `git push --force` on an open PR** | Recompute the contract diff from the new commit head against base and update the existing idempotent PR comment. |
| **Conflict in central docs repo at PR creation time** | Always fetch the latest default-branch HEAD before applying patches; if `original_snippet` no longer matches, inform the developer in the PR comment without creating a broken PR. |
| **Single code change impacts 15+ documentation files** | Bundle all fixes into **one** atomic documentation PR and collapse the file list in the source PR comment for readability. |
| **Customer revokes access to a repository** | Immediately purge all indexed symbols and metadata associated with the removed repository. |

---

## 7. Success Metrics (KPIs) & Validation Gates

### Product North Star & Quality KPIs

- **North Star — Verified Fixes Merged:** Weekly count of merged documentation PRs initiated by DocGuard.
- **Fix Acceptance Rate:** > 60% of bot suggestions resulting in `/docguard pr` and a merged documentation fix.
- **False Positive Rate:** < 5% of alerts flagged as false alarms (Noise Dismissal Rate < 10%).
- **Time-to-First-Value:** < 5 minutes from GitHub App installation to first Documentation Health Score report.

### Business Gates

- **Phase 1 (CLI — Go / No-Go Gate):**
  - >= 30 confirmed real documentation bugs found across 20 public OSS/DevTools projects (real errors in at least 10 of 20 projects).
  - > 30% of Trojan Horse fix PRs accepted and merged by maintainers.
  - >= 3 discovery calls with Engineering/DevRel leaders resulting in commitment to a paid CI pilot.
- **Phase 2 (SaaS):**
  - **Activation Rate:** > 50% of installations pairing >= 1 repo and completing their first scan within 24 hours.
  - **Gross Margin:** > 90% after infrastructure and AI inference costs.
  - **Net Dollar Retention (NDR):** > 115% annually driven by Land & Expand across SDK repositories.

---

## 8. Risks & Business Mitigations

| Risk | Impact | Business Mitigation |
|------|--------|---------------------|
| Ambiguous prose docs without explicit code symbols | Medium (False Negative) | Explicitly accepted in MVP — prioritize high-precision hard facts (API paths, code blocks, field names). |
| Feature flags hiding unreleased code merged to `main` | High (Premature public doc leak) | Bot defaults to commenting and requires explicit human action (`/docguard pr` or `/docguard defer` for Draft PRs). |
| Broad GitHub App permissions blocking installation | High (Conversion drop) | Start in read-only mode on the docs repo (reporting + inline diff preview); write permissions are an optional second step after trust is earned. |
| Large monorepos hitting VCS API limits | Medium | Fetch only changed files from PR diffs rather than full clones; maintain an incrementally updated symbol index. |

---

## 9. Open Questions for Technical Discussions

The following decisions are intentionally left open at the business-requirements stage and should be resolved during technical design:

1. **Runtime, Language & Shared Core Packaging:** What language/runtime and monorepo/package structure best supports sharing the core engine (`ContractExtractor`, `DocIndexer`, `DriftVerifier`) across both the Phase 1 local CLI and Phase 2 SaaS?
2. **Contract Parsing Strategy:** Which parsers and diffing algorithms provide the highest accuracy and lowest maintenance for OpenAPI 3.0/3.1 (including `$ref` resolution and external schemas) and TypeScript `.ts`/`.d.ts` exported surfaces?
3. **Documentation Indexing & Auto-Discovery:** How should Markdown/MDX ASTs, code blocks, `curl` commands, and `llms.txt` be tokenized and indexed to maximize recall without manual mapping files, while supporting doc versioning and incremental updates?
4. **AI Provider, Model Routing & BYOC:** Which LLM provider(s), structured-output enforcement mechanism, and tiered model-routing strategy meet the P50 < 20s SLA, < 5% FPR, > 90% Gross Margin, Zero Code Retention, and Enterprise BYOC requirements?
5. **Cloud Compute, Orchestration & Zero-Retention Architecture:** What serverless/containerized execution, queueing, debouncing, and ephemeral storage architecture guarantees Zero Code Retention, < 500 ms webhook ack, and fault-tolerant retries?
6. **Metadata Persistence & Tenant Isolation:** What database/indexing technology and partitioning strategy best fits installation configs, inverted symbol indexes, PR history, usage metering, and immediate purge on repo revocation?
7. **CI-Generated OpenAPI Ingestion:** What secure authentication and payload contract should the CI action use when OpenAPI specs are generated dynamically in CI rather than committed in git?
8. **Admin Panel, Auth & Billing Integration:** What lightweight web stack, VCS authentication flow, and subscription billing/portal integration minimize Phase 2 time-to-market while supporting compliance audit exports?
