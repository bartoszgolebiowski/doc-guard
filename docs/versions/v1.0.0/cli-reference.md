::: info Snapshot Documentation (v1.0.0)
You are viewing the archived documentation snapshot for **v1.0.0**. [Switch to the latest documentation →](/)
:::
# CLI Reference

## Command Syntax

```bash
docguard scan --spec <path> --docs <path> [options]
```

*(When running from a local build: `node dist/cli/index.js scan ...`)*

## Flags

| Flag | Required | Default | Description |
| --- | :---: | --- | --- |
| `--config <file>` | No | — | Multi-spec config JSON (`docguard.config.json`) defining multiple targets |
| `--spec <path>` | Yes* | — | Path to OpenAPI `3.0.x` or `3.1.x` YAML/JSON file (*unless `--config`) |
| `--base-spec <path>` | No | — | Base OpenAPI spec for incremental diff mode (**0 contract changes = 0 AI calls**) |
| `--docs <path>` | Yes* | — | Path to target documentation directory (*unless `--check-spec-prose` or `--config`) |
| `--check-spec-prose` | No | `false` | Verify OpenAPI internal `description`/`example` blocks against their own schema |
| `--exclude <glob>` | No | Built-in defaults | Repeatable glob pattern to exclude (e.g. `--exclude "v1/**"`) |
| `--dry-run` | No | `false` | Deterministic extraction + matching only (**0 AI calls**) |
| `--single-pass` | No | `false` | Use single-pass LLM check instead of full `Detective → Critic → Repair` workflow |
| `--deep` | No | `false` | Escalate flagged/uncertain pairs to the tool-calling Deep Investigation Agent (Goal/AC/DoD loop) |
| `--max-steps <N>` | No | `5` | Maximum tool-calling steps per pair in `--deep` mode |
| `--max-checks <N>` | No | Unlimited | Cap total candidate pairs sent to the LLM (balanced across priorities) |
| `--max-tokens <N>` | No | Unlimited | Hard LLM token budget circuit breaker (stops dispatching new uncached checks once reached) |
| `--max-changed-ops <N>` | No | `25` | Giant-PR guardrail threshold in `--base-spec` diff mode |
| `--concurrency <N>` | No | `5` | Max concurrent LLM verification workers |
| `--format <fmt>` | No | `markdown` | Single-report format: `markdown` \| `html` \| `agent-json` \| `pr-comment` \| `sarif` |
| `--output <file>` | No | `stdout` | Write single report (in `--format`) to `<file>` |
| `--report-dir <dir>` | No | — | Emit **all 3 reports** in `<dir>`: `report.md`, `report.html`, `report.agent.json` |
| `--summary-json <file>` | No | — | Write strictly **zero-code ROI summary JSON** (0 snippets, 0 paths) |
| `--cache <file>` | No | — | Checkpoint/resume JSON file (skips already-verified pairs on retry/re-run) |
| `-h`, `--help` | No | — | Show usage help |
| `-v`, `--version` | No | — | Show CLI version |

## Environment Variables

| Variable | Required | Default | Description |
| --- | :---: | --- | --- |
| `DOCGUARD_API_KEY` | Live scans | — | Bearer API key for your OpenAI-compatible LLM provider |
| `DOCGUARD_BASE_URL` | No | `https://api.openai.com/v1` | Base URL (or full `/chat/completions` endpoint) |
| `DOCGUARD_MODEL` | No | `gpt-4o-mini` | Primary model identifier |
| `DOCGUARD_FALLBACK_MODEL` | No | — | Optional faster fallback model used on final retry after timeouts/5xx |
| `DOCGUARD_TIMEOUT_MS` | No | `60000` | Per-request timeout in milliseconds |
| `DOCGUARD_MAX_RETRIES` | No | `3` | Max retries on HTTP `429`/`5xx`/network errors (honors `Retry-After` up to 15s) |

## Exit Codes

| Code | Meaning |
| :---: | --- |
| `0` | Clean — zero confirmed contradictions (`>= 0.85`), or `--dry-run` succeeded |
| `2` | Drift found — one or more confirmed contradictions (`>= 0.85` confidence) |
| `1` | Fatal error — invalid CLI flags, malformed/Swagger 2.0 spec, missing docs dir, or missing `DOCGUARD_API_KEY` |

## Inline Suppressions (`docguard-ignore`)

Silence intentional illustrative or legacy examples deterministically (0 LLM tokens spent):

```markdown
<!-- docguard-ignore-next-line intentional legacy example -->
```bash
curl -X GET https://api.example.com/v1/legacy-endpoint
```

<!-- docguard-ignore-start -->
Legacy migration notes mentioning `DELETE /v1/old-route`.
<!-- docguard-ignore-end -->
```

Inside fenced code blocks, `# docguard-ignore`, `// docguard-ignore`, `# docguard-ignore-next-line`, and `// docguard-ignore-next-line` are also supported.

## Batch Auditing Public Repositories

Use the included batch script to audit multiple repos from a JSON manifest (auto-enabling sparse shallow clones and `--cache` checkpoints):

```bash
# Dry-run all targets in scripts/targets.json (0 AI calls)
node scripts/audit-targets.mjs

# Live agentic audit on a single target (generates MD + HTML + Agent JSON)
node --env-file=.env scripts/audit-targets.mjs --live --only novu --max-checks 10

# Run against a custom manifest
node --env-file=.env scripts/audit-targets.mjs --targets scripts/targets-20.json --dry-run
```
