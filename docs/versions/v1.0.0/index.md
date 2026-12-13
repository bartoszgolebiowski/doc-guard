---
layout: home

hero:
  name: "DocGuard"
  text: "Stop Shipping Broken API Docs & Stale llms.txt"
  tagline: "Deterministic-plus-agentic OpenAPI 3.0/3.1 truth linter for separate API & docs repos. Zero mapping files. Zero prose rewrites. < 5% false positives."
  actions:
    - theme: brand
      text: Get Started in 30s
      link: /versions/v1.0.0/getting-started
    - theme: alt
      text: See Real Bugs Caught
      link: /versions/v1.0.0/examples
    - theme: alt
      text: Connect to CI/CD (Contact)
      link: mailto:bartosz.golebiowski24@gmail.com

features:
  - icon: 🎯
    title: Zero-Config Cross-Repo & Diff Gating
    details: Point --spec (and optional --base-spec) at your OpenAPI 3.0/3.1 file and --docs at your separate Mintlify, Docusaurus, or Fumadocs repo. 0 contract changes = 0 AI calls, with zero docs-map.yaml.
  - icon: 🛡️
    title: Adversarial Critic, Deep Agent & Minimal Diffs
    details: Every finding passes an Adversarial Critic (or optional --deep tool-calling Goal/AC/DoD agent), a >= 0.85 confidence gate, and verbatim exact-once snippet validation.
  - icon: 🤖
    title: Coding-Agent Context & llms.txt Hygiene
    details: Audits llms.txt, llms-full.txt, CLAUDE.md, AGENTS.md, .cursorrules, and SKILL.md so Cursor, Claude Code, and Copilot stop generating broken API calls.
  - icon: 🔒
    title: Zero Code Retention, Redaction & FinOps
    details: Runs ephemerally in your CI runner with pre-LLM secret redaction, --max-tokens circuit breaker, SARIF 2.1.0, and BYOK OpenAI, OpenRouter, Ollama, or Bedrock endpoints.
---

::: info Snapshot Documentation (v1.0.0)
You are viewing the archived documentation snapshot for **v1.0.0**. [Switch to the latest documentation →](/)
:::

## Catch Real Runtime Bugs Before Developers Copy-Paste Them

```diff
- curl "http://localhost:8108/collections/products/documents/search" \
+ curl -G "http://localhost:8108/collections/products/documents/search" \
  -H "X-TYPESENSE-API-KEY: ${API_KEY}" \
  --data-urlencode "q=red shirts"
```

```diff
- | **Update User** | `PUT /profiles/:id` | `PUT /v2/subscribers/:subscriberId` |
+ | **Update User** | `PUT /profiles/:id` | `PATCH /v2/subscribers/:subscriberId` |
```

## Three Outputs Out of the Box (`--report-dir`)

1. **`report.md`** — Concise, 60-second engineering & PR-ready Markdown report with OpenAPI contract citations.
2. **`report.html`** — Standalone offline interactive HTML dashboard with severity filters, Agentic Verification Traces, and 1-click **Copy Agent Fix & PR Prompt** buttons.
3. **`report.agent.json`** — Machine-actionable JSON (`schemaVersion: "1.0"`) with exact line ranges, unified diffs, and ready-to-run fix prompts for coding agents.

---

### Want DocGuard in Your CI/CD Pipeline?

DocGuard can run locally today and connect directly to your GitHub Actions / CI pipelines to catch documentation drift automatically on every API PR.  
**Reach out:** [bartosz.golebiowski24@gmail.com](mailto:bartosz.golebiowski24@gmail.com)
