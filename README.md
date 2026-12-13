# DocGuard

**Deterministic-plus-agentic OpenAPI documentation truth linter.**

DocGuard catches **hard, high-confidence contradictions** between your **OpenAPI 3.0 / 3.1 specification** and your **developer documentation & coding-agent context files** (`.md`, `.mdx`, `llms.txt`, `llms-full.txt`, `CLAUDE.md`, `AGENTS.md`, `.cursorrules`, `.cursor/rules/*.mdc`, `.github/copilot-instructions.md`, `SKILL.md`) — even when your API code and documentation live in completely separate repositories, with **zero manual mapping files** (`no docs-map.yaml`), **pre-LLM secret redaction**, **FinOps token guardrails (`--max-tokens`)**, and **Zero Code Retention**.

---

## Why DocGuard?

When APIs evolve, human-written tutorials, `curl` examples, and `llms.txt` files silently drift out of sync:
- Developers copy-paste quickstarts and hit `400 Bad Request` or `405 Method Not Allowed`.
- AI coding agents (Cursor, Claude Code, Copilot) reading `llms.txt` / `llms-full.txt` generate broken integrations.
- Legacy Docs-as-Code tools fail because nobody maintains manual mapping files, while naive LLM doc-generators create PR fatigue and AI slop.

DocGuard **strictly validates** — it never rewrites your prose or auto-pushes PRs. It outputs surgical, exact-once minimal diffs backed by OpenAPI citations.

### Real Open-Source Examples Caught Live
- **Novu (`novuhq/docs`):** Caught `PUT /v2/subscribers/:subscriberId` documented as a live endpoint when OpenAPI only supports `PATCH` (plus response-only fields `providerId`/`channel`/`contextKeys` in `POST /v1/channel-endpoints` examples).
- **Typesense (`typesense/typesense-website`):** Caught `curl ... --data-urlencode` missing `-G` (sending `POST` instead of `GET /collections/{collectionName}/documents/search`).
- **Meilisearch (`meilisearch/documentation`):** Caught `"release_date:desc"` string sent where OpenAPI requires `{"desc": "release_date"}`.
- **Resend (`llms-full.txt`):** Caught OAuth endpoints documented for AI agents (`POST /oauth/token`, `POST /oauth/revoke`, `POST /oauth/register`) missing from `resend/resend-openapi`.

---

## How It Works (`Static → Agentic LLM → Static`)

```mermaid
flowchart LR
  A["OpenAPI 3.0 / 3.1 Spec<br/>(YAML / JSON)"] --> B["Static ContractExtractor<br/>(yaml + bounded $ref)"]
  C["Docs Repo<br/>(.md, .mdx, llms.txt)"] --> D["Static DocIndexer<br/>(picomatch + curl/MDX scanner)"]
  B --> E["Specificity Path Matcher<br/>(±30-line CandidatePairs)"]
  D --> E
  E -->|"--dry-run (0 AI calls)"| R["Reports<br/>(MD / HTML / Agent JSON)"]
  E -->|"Live Scan (BYOK LLM)"| F["Detective Agent<br/>(+ Schema Repair Retry)"]
  F -->|"Flagged"| G["Adversarial Critic Agent<br/>(Allowlist + Historical Filter)"]
  G -->|"Approved >= 0.85"| H["Static Minimal Diff Guard<br/>(+ Self-Healing Snippet Retry)"]
  H --> R
```

- **Built on lean open-source foundations:** TypeScript (ESM, Node.js `>= 20`), [`yaml`](https://github.com/eemeli/yaml) for OpenAPI 3.0/3.1 parsing, [`picomatch`](https://github.com/micromatch/picomatch) for cross-platform glob filtering, [`vitest`](https://vitest.dev/) for testing, and Node's native `fetch` for any OpenAI-compatible BYOK LLM endpoint (OpenAI, OpenRouter, Ollama, LiteLLM/Bedrock proxy).

---

## 30-Second Quickstart

```bash
# 1. Install & build
npm install
npm run build

# 2. Preview candidate pairs with 0 AI calls (--dry-run)
node dist/cli/index.js scan \
  --spec tests/fixtures/openapi/acme-v31.yaml \
  --docs tests/fixtures/docs \
  --exclude "v1/**" \
  --dry-run

# 3. Run live agentic audit & generate all 3 reports (MD + HTML + Agent JSON)
export DOCGUARD_API_KEY="sk-..."
# Optional: OpenRouter / custom OpenAI-compatible provider
# export DOCGUARD_BASE_URL="https://openrouter.ai/api/v1"
# export DOCGUARD_MODEL="openai/gpt-4o-mini"

node dist/cli/index.js scan \
  --spec path/to/openapi.yaml \
  --docs path/to/docs \
  --max-checks 25 \
  --report-dir reports/my-audit
```

Running with `--report-dir` generates three ready-to-use outputs:
1. **`report.md`** — Concise, PR-ready Markdown summary with OpenAPI citations and before/after diffs.
2. **`report.html`** — Standalone offline interactive HTML dashboard with severity filters, search, expandable Agentic Verification Traces, and 1-click **Copy Agent Fix & PR Prompt** buttons.
3. **`report.agent.json`** — Verbose `schemaVersion: "1.0"` JSON with exact line ranges, unified diffs, Critic notes, and ready-to-run `agentFixPrompt` / `batchFixPrompt` for downstream coding agents.

---

## Documentation

- [Getting Started & Installation](./docs/getting-started.md) — Prerequisites, setup, `.env` BYOK providers (OpenAI, OpenRouter, Ollama, Bedrock via LiteLLM), and your first scan.
- [GitHub Action (CI Truth Gate)](./docs/github-action.md) — Cross-repo `base..head` OpenAPI diffing, 0-AI-call No-Op, idempotent PR comments, and zero-code ROI summary artifacts.
- [How It Works & Open-Source Architecture](./docs/how-it-works.md) — Deep dive into Static vs. Agentic LLM stages, Non-Contradiction Allowlist, Minimal Diff safety, and Zero Code Retention.
- [CLI Reference](./docs/cli-reference.md) — Complete flag reference (`--base-spec`, `--config`, `--check-spec-prose`, `--max-tokens`, `--format sarif|pr-comment`), inline `docguard-ignore` suppressions, exit codes (`0`/`1`/`2`), and checkpoint caching.
- [Programmatic Core API Reference](./docs/api-reference.md) — Import `docguard`'s decoupled `src/core/` engine directly into TypeScript/Node.js scripts or CI/CD pipelines.
- [Security Policy & Zero Code Retention](./SECURITY.md) — Exact data-flow boundary, pre-LLM secret redaction, and vulnerability reporting.
- [Changelog](./CHANGELOG.md) — Release history and versioned changes.
