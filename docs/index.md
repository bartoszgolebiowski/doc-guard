---
layout: home

hero:
  name: "DocGuard"
  text: "Stop Shipping Broken API Docs & Stale llms.txt"
  tagline: "Deterministic-plus-agentic OpenAPI 3.0/3.1 truth linter for separate API & docs repos. Zero mapping files. Zero prose rewrites. < 5% false positives."
  actions:
    - theme: brand
      text: Get Started in 30s
      link: /getting-started
    - theme: alt
      text: See Real Bugs Caught
      link: /examples
    - theme: alt
      text: Connect to CI/CD (Contact)
      link: mailto:bartosz.golebiowski24@gmail.com

features:
  - icon: 🎯
    title: Zero-Config Cross-Repo Discovery
    details: Point --spec at your OpenAPI 3.0/3.1 file and --docs at your separate Mintlify, Docusaurus, Fumadocs, or llms.txt repo. No docs-map.yaml required.
  - icon: 🛡️
    title: Adversarial Critic & Minimal Diffs
    details: Every AI finding passes an Adversarial Critic (blocking allowlist & migration-guide false positives), a >= 0.85 confidence gate, and exact-once snippet validation.
  - icon: 🤖
    title: Agent-Readiness for llms.txt
    details: Audits llms.txt and llms-full.txt so Cursor, Claude Code, and Copilot stop generating broken API calls for your customers.
  - icon: 🔒
    title: Zero Code Retention & BYOK
    details: Runs locally or ephemerally in your CI runner. Only isolated ±30-line excerpts go to your own OpenAI, OpenRouter, Ollama, or Bedrock proxy endpoint.
---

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
