::: info Snapshot Documentation (v1.0.0)
You are viewing the archived documentation snapshot for **v1.0.0**. [Switch to the latest documentation →](/)
:::
# Getting Started & Installation

## Prerequisites

- **Node.js `>= 20.0.0`** (uses native `fetch` and `AbortSignal.timeout`)
- **npm** (bundled with Node.js)
- **Git** (optional, required only if using `scripts/audit-targets.mjs` to shallow-clone external docs repos)

## Installation (From Source)

```bash
git clone <your-repo-url> doc-guard
cd doc-guard
npm install
npm run build
```

Verify the installation with the offline test suite (0 external API calls):

```bash
npm run typecheck
npm test
```

---

## Step 1: Run a Safe Dry-Run (0 AI Calls)

Always start with `--dry-run` to inspect how many documentation files, OpenAPI operations, and candidate pairs are discovered before spending any LLM tokens:

```bash
node dist/cli/index.js scan \
  --spec path/to/openapi.yaml \
  --docs path/to/docs \
  --exclude "v1/**" \
  --dry-run
```

## Step 2: Configure Your BYOK LLM Provider

DocGuard uses a zero-dependency OpenAI-compatible HTTP client. Create a `.env` file in the project root (already gitignored) or export environment variables:

### OpenAI (Default)
```bash
DOCGUARD_API_KEY=sk-...
DOCGUARD_BASE_URL=https://api.openai.com/v1
DOCGUARD_MODEL=gpt-4o-mini
```

### OpenRouter
```bash
DOCGUARD_API_KEY=sk-or-v1-...
DOCGUARD_BASE_URL=https://openrouter.ai/api/v1
DOCGUARD_MODEL=openai/gpt-4o-mini
# Optional fast fallback if primary model times out:
DOCGUARD_FALLBACK_MODEL=google/gemini-2.5-flash
```

### Local Ollama (100% Local, Zero Cloud Egress)
```bash
DOCGUARD_API_KEY=ollama
DOCGUARD_BASE_URL=http://localhost:11434/v1
DOCGUARD_MODEL=qwen2.5-coder:14b
```

### AWS Bedrock (via LiteLLM Proxy or Bedrock OpenAI-Compatible Endpoint)
```bash
DOCGUARD_API_KEY=your-proxy-or-bedrock-key
DOCGUARD_BASE_URL=http://localhost:4000/v1
DOCGUARD_MODEL=bedrock/anthropic.claude-3-5-sonnet-20241022-v2:0
```

### Recommended Models & CI Cost Guidance

For fast, predictable CI runs, prefer **non-reasoning structured-output models** over heavy chain-of-thought reasoning models:

| Model Class | Examples | Typical Output / Pair | Best For |
| --- | --- | --- | --- |
| **Fast Structured (Recommended)** | `gpt-4o-mini`, `claude-3-5-haiku`, `gemini-2.5-flash` | ~250–600 tokens | Everyday PR gating (`agentic` mode) |
| **Frontier Structured** | `gpt-4.1`, `claude-sonnet-4` | ~300–700 tokens | Complex multi-step `--deep` investigations |
| **Reasoning Models (Avoid in CI)** | `o3-mini`, `*-thinking`, `muse-ember` | ~3,000–7,000+ tokens | Hidden thinking tokens inflate CI latency and output cost 5–10× |

Always pair CI runs with `--base-spec` (0 contract changes = 0 AI calls) and `--max-tokens 100000` as a hard FinOps circuit breaker.

## Step 3: Run a Live Agentic Audit

Node.js 20.6+ loads `.env` natively via `--env-file=.env`:

```bash
node --env-file=.env dist/cli/index.js scan \
  --spec path/to/openapi.yaml \
  --docs path/to/docs \
  --exclude "v1/**" \
  --max-checks 25 \
  --cache .audit-cache/my-audit-checkpoint.json \
  --report-dir reports/my-audit
```

Open `reports/my-audit/report.html` in any browser to review confirmed findings, inspect Agentic Verification Traces, and copy harness-ready Fix & PR prompts.
