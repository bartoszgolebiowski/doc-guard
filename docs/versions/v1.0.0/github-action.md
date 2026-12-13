::: info Snapshot Documentation (v1.0.0)
You are viewing the archived documentation snapshot for **v1.0.0**. [Switch to the latest documentation →](/)
:::
# GitHub Action (CI Truth Gate)

DocGuard's thin composite GitHub Action runs **100% inside your own GitHub Actions runner** with **Zero Code Retention** and **BYOK LLM inference**:

- **Deterministic No-Op:** 0 OpenAPI contract changes = **0 AI calls, 0 PR comments**.
- **Cross-Repo Native:** Check out your separate docs repository with `contents: read` — zero `docs-map.yaml`.
- **Non-Blocking by Default:** Posts **1 single idempotent PR comment** (`<!-- docguard-pr-comment -->`) with minimal diffs and a 1-click **Copy Fix Prompt for Cursor / Claude Code**.
- **FinOps & InfoSec Guardrails:** Built-in `--max-tokens` circuit breaker, Giant-PR guardrail (`max-changed-ops`), pre-LLM secret redaction, and an optional **zero-code ROI summary JSON** (`docguard-roi-summary.json`).

---

## Quickstart: Cross-Repo Pull Request Workflow

Add `.github/workflows/docguard.yml` to your **API repository**:

```yaml
name: DocGuard API Truth Check

on:
  pull_request:
    branches: [main]

permissions:
  contents: read
  pull-requests: write

jobs:
  docguard:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout API repo (with base commit for diffing)
        uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - name: Checkout separate Docs repo (read-only)
        uses: actions/checkout@v4
        with:
          repository: your-org/your-docs-repo
          path: _docs
          token: ${{ secrets.DOCS_READ_TOKEN }} # Optional for private docs repos

      - name: Run DocGuard
        uses: bartoszgolebiowski/doc-guard@v1 # or @main prior to first v1 tag
        env:
          DOCGUARD_API_KEY: ${{ secrets.DOCGUARD_API_KEY }}
          # Optional BYOK provider (OpenRouter, Azure OpenAI, Bedrock via LiteLLM):
          # DOCGUARD_BASE_URL: https://openrouter.ai/api/v1
          # DOCGUARD_MODEL: openai/gpt-4o-mini
        with:
          spec: openapi.yaml
          docs: _docs
          max-checks: "25"
          max-tokens: "100000"
          max-changed-ops: "25"
          deep: "false" # Set "true" to enable tool-calling Deep Investigation Agent
          fail-on-drift: "false" # Non-blocking informational mode
          skip-label: "docguard:skip"
          summary-json: "docguard-roi-summary.json"

      - name: Upload Zero-Code ROI Summary Artifact
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: docguard-roi-summary
          path: docguard-roi-summary.json
          if-no-files-found: ignore
```

## Notes
- **Feature-Flagged PRs:** Add the `docguard:skip` label to any PR to bypass DocGuard completely.
- **CI-Generated Specs:** If your OpenAPI spec is generated in CI rather than tracked in Git, pass both `base-spec: path/to/base-openapi.yaml` and `spec: path/to/head-openapi.yaml`.
- **Auto-Resolving Comments:** Once an engineer fixes the flagged doc drift in a subsequent commit, DocGuard automatically updates its existing PR comment to a green **Pass** status.
