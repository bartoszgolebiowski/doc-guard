# DocGuard MVP 0 — Founder (PO) vs. Potential Client Discovery (5 Iterations)

**Date:** 2026-12-13  
**Personas:**
- **Founder / Product Owner:** Focused on lean MVP 0 validation (`>=15` public audits, `<5%` FPR, `>30%` Trojan Horse PR merge rate, `>=3` paid CI pilots at `$300–500/mo`) without scope creep.
- **Potential Client (ICP):** Head of DevRel + Staff Platform Engineer + VP Engineering at a Series B API-first SaaS (40–120 engineers, separate `api` and `docs` repos, Mintlify/Docusaurus + `llms.txt`).

**Objective:** Surface business-critical missing functionalities and customization gaps in the current MVP 0 implementation, and strictly classify each as **Fix in MVP 0**, **Unlock in MVP 1 (Paid Pilot)**, or **Out of Scope / GA**.

---

## Iteration 1: Real-World Spec & Doc Customization ("Our docs use sandbox URLs & intentional conventions")

- **Potential Client:**
  > "Our OpenAPI spec has `servers: [{ url: 'https://api.acme.com/v2' }]` — or worse, omits `servers` completely because our gateway injects it at deploy time. Meanwhile our docs use `https://sandbox.acme.com/v2` and we have 4 pages with intentional simplified examples. Right now your CLI has `--exclude`, which only skips whole files. How do I tell DocGuard about our sandbox host, or ignore `MEDIUM` deprecation warnings while we focus on `HIGH` breaking bugs?"
- **Founder (PO):**
  > "We refuse to bring back `docs-map.yaml` — manual mapping files are why legacy Docs-as-Code tools die. However, you exposed two genuine MVP 0 gaps:
  > 1. Many real public OpenAPI specs omit `servers` or use a different host (`sandbox.*`, `api.eu.*`) in docs than in the spec. Without a `--server-url <url>` CLI flag (repeatable), DocGuard's external-host filter will silently drop valid doc examples!
  > 2. During both Trojan Horse outreach and a Day-1 pilot, teams want to filter out `MEDIUM`/`LOW` noise and focus only on `HIGH` runtime-breaking bugs."
- **Triage Verdict:**
  - **MVP 0 Business-Critical Gap:** Add `--server-url <url>` (repeatable host/basePath override) and `--min-severity <HIGH|MEDIUM|LOW>` (or `--fail-on <HIGH|MEDIUM|LOW>`).
  - **MVP 1 (Paid Pilot):** Inline `<!-- docguard-ignore -->` suppression and PR label bypass (`docguard:skip`, already in `ACTN-02`).
  - **Out of Scope:** Custom per-endpoint YAML rule engines or manual `docs-map.yaml`.

---

## Iteration 2: Actionability & Automation ("Markdown is nice to read, but how do I apply fixes or wire it to CI/Slack?")

- **Potential Client:**
  > "Your 60-second Markdown report is great for a human reviewing 2 bugs. But when you run a Day-1 Baseline Audit on my 200-page docs repo and find 18 real bugs, my DevRel engineer is NOT going to copy-paste 18 before/after blocks by hand. And if I want to send findings to Slack, Jira, or a CI dashboard, I can't parse Markdown tables!"
- **Founder (PO):**
  > "Spot on. We will never auto-push unreviewed commits to public docs (feature-flag leak risk), so human review stays default. But making verified fixes *effortless to apply* and *machine-readable* is a direct conversion lever:
  > 1. `--format <markdown|json>` in MVP 0 is tiny (~20 lines) and immediately lets pilot buyers pipe results into CI scripts, Slack alerts, or ROI trackers.
  > 2. A `git apply`-ready unified `--patch <file>` export is huge for paid pilots when applying 10–20 verified diffs in one click."
- **Triage Verdict:**
  - **MVP 0 Business-Critical Gap:** Add `--format <markdown|json>` and `--fail-on <HIGH|MEDIUM|LOW>` exit-code threshold.
  - **MVP 1 (Paid Pilot):** Unified `.patch` export (`--patch <file>`, already planned in `ACTN-03`).
  - **Out of Scope / GA:** Built-in Jira/Linear/Slack OAuth integrations (JSON output lets clients wire webhooks in 5 lines).

---

## Iteration 3: Speed, Token Cost Visibility & FinOps ("Why is it sequential, and how much will this run cost me?")

- **Potential Client:**
  > "I looked under the hood: your `DriftVerifier` runs `for (const pair of pairsToCheck)` **one LLM call at a time**! If a baseline audit has 60 candidate pairs at ~2s per LLM call, that's **2 minutes** — way past your `<60s P95` target. Also, your `--dry-run` tells me '50 candidate pairs found', but my CTO asks: *'How many tokens and dollars will that burn on our BYOK key?'* You don't show an estimate!"
- **Founder (PO):**
  > "Ouch — that's a legitimate engineering & FinOps gap for MVP 0.
  > 1. Sequential execution will make every 50-pair Trojan Horse audit painfully slow and will violate our `<60s` target on Day 1. Adding bounded concurrency (`--concurrency <N>`, default `5`) cuts a 50-pair scan from ~100s to ~20s with minimal code.
  > 2. Showing estimated prompt tokens (`~chars / 4`) in `--dry-run` turns `--dry-run` into an instant FinOps approval screen for CTOs before they spend a cent."
- **Triage Verdict:**
  - **MVP 0 Business-Critical Gap:** Add bounded concurrency (`--concurrency <N>`, default `5`) to `DriftVerifier` and display **Estimated Prompt Tokens** in `--dry-run` Scan Summary.
  - **MVP 1 (Paid Pilot):** Remote `--spec https://...` fetch + `--base-spec`/`--head-spec` diffing (0 AI calls when 0 contract changes).
  - **Out of Scope / GA:** Live per-provider pricing tables / billing dashboards.

---

## Iteration 4: Coverage Beyond `curl` ("What about response JSON blocks & `<ParamField>` tables further down the page?")

- **Potential Client:**
  > "Only ~40% of our docs bugs are inside `curl` blocks. The other 60% are in standalone JSON response blocks and Mintlify `<ParamField>` / Docusaurus parameter tables sitting 50–100 lines below the endpoint heading! Right now your `scanner.ts` extracts `JSON_BLOCK`, but `path-matcher.ts` skips it because it has no URL — so anything outside `±30` lines of a `curl` block is completely blind!"
- **Founder (PO):**
  > "This is a classic precision-vs-recall tradeoff. Matching standalone JSON blocks purely by key names (`id`, `email`, `status`) would match 20 wrong endpoints and blow up our `<5%` False Positive Rate.
  > However, if a Markdown/MDX page has an endpoint heading or `curl` under `## Create Customer`, inheriting that **nearest preceding endpoint context within the same Markdown section** (capped to the current `##`/`###` heading) safely extends coverage to response JSON blocks and `<ParamField>` tables without blind key-matching!"
- **Triage Verdict:**
  - **MVP 0 Decision (Hold Line on `<5%` FPR):** Keep `±30`-line anchored matching for MVP 0 outreach so precision stays `>=95%` on the first 15 public audits.
  - **MVP 1 (Paid Pilot):** Add **same-section endpoint inheritance** for `JSON_BLOCK` and `<ParamField>` tables + TypeScript `.ts`/`.d.ts` AST diffing (`ACTN-04`).
  - **Out of Scope / GA:** Multi-language Python/Go/Java SDK AST parsing.

---

## Iteration 5: Enterprise / Series B Procurement & Pilot Readiness ("Azure OpenAI, InfoSec Egress Proof, & Pilot ROI")

- **Potential Client (VP Eng + InfoSec):**
  > "Two blockers before I sign a `$400/mo` pilot:
  > 1. **InfoSec / Enterprise AI:** We don't use public OpenAI — we use **Azure OpenAI** (which requires `api-key: <key>` header instead of `Authorization: Bearer` and `?api-version=...`) or **AWS Bedrock / internal LiteLLM proxy**. Can your BYOK client talk to Azure OpenAI? Also, can we audit *exactly* what snippets leave our runner?
  > 2. **VP Eng ROI:** How do I test DocGuard on just our `quickstart/` + `llms.txt` first, and show my board a clean Day-30 ROI summary?"
- **Founder (PO):**
  > "Great news on scope targeting: `--docs path/to/docs/quickstart` already lets you pilot a single subfolder with zero config!
  > For InfoSec: `--format json` + zero-code run metadata gives VP Eng clean Day-30 ROI stats, and supporting Azure OpenAI's `api-key` header (e.g., via `DOCGUARD_API_HEADER` or auto-detecting `*.openai.azure.com`) removes a massive Series B/C procurement blocker with ~10 lines of code!
  > Meanwhile, a full `--dump-prompts` debug flag for InfoSec inspection is trivial in MVP 1 if an InfoSec team asks to verify egress payloads."
- **Triage Verdict:**
  - **MVP 0 Business-Critical Gap (Small & High-Leverage):** Auto-support Azure OpenAI (`api-key` header when `DOCGUARD_BASE_URL` contains `.openai.azure.com` or optional `DOCGUARD_API_HEADER`).
  - **MVP 1 (Paid Pilot):** Zero-code ROI JSON metadata artifact (`ACTN-02`) + optional `--dump-egress <file>` for InfoSec sign-off.
  - **Out of Scope / GA:** Managed AI proxy, self-hosted SaaS backend, SOC2 Type II portal.

---

## Consolidated Action Matrix: What Is Missing Today?

### Priority 1 — High-ROI MVP 0 Gaps (Small, Directly Impact Outreach & First Pilot)
| # | Missing Capability | Why Business-Critical for MVP 0 | Est. Effort |
| --- | --- | --- | --- |
| **1** | **Bounded LLM Concurrency (`--concurrency <N>`, default `5`)** | Sequential verification makes 50-pair audits take ~100s instead of ~20s; breaks `<60s` expectation. | Small (~20 lines) |
| **2** | **`--dry-run` Estimated Prompt Tokens** | Gives CTOs/operators instant FinOps cost visibility before spending BYOK tokens. | Tiny (~15 lines) |
| **3** | **`--server-url <url>` (repeatable) override** | Real public specs often omit `servers` or use `sandbox.*` in docs; without this, valid doc examples get silently dropped. | Small (~25 lines) |
| **4** | **`--format <markdown\|json>` & `--fail-on <HIGH\|MEDIUM\|LOW>`** | Enables machine-readable CI/Slack scripting and lets teams gate only on `HIGH` runtime-breaking bugs. | Small (~40 lines) |
| **5** | **Azure OpenAI header compatibility** | Series B/C enterprises frequently mandate Azure OpenAI (`api-key` header) instead of public OpenAI. | Tiny (~10 lines) |

### Priority 2 — Defer to MVP 1 (Paid Pilot Unlockers)
1. **Unified `.patch` export (`--patch <file>`)** (`ACTN-03`) — 1-command `git apply` for Day-1 Baseline Audits.
2. **Inline `<!-- docguard-ignore -->` suppression + PR label bypass** (`ACTN-02`) — prevents alert fatigue in CI.
3. **Same-section endpoint inheritance for `JSON_BLOCK` & `<ParamField>` tables** — closes the `>30`-line blind spot safely.
4. **GitHub Action + `base..head` diffing + TypeScript AST** (`ACTN-01..04`).
5. **InfoSec `--dump-egress` payload audit log**.

### Priority 3 — Explicitly Out of Scope (Do Not Build)
- Manual `docs-map.yaml` or per-endpoint rule DSLs.
- Auto-pushing unreviewed PRs to public docs.
- Native Jira/Linear/Slack OAuth apps or hosted SaaS dashboards.
- Python/Go/Java SDK AST parsers.
