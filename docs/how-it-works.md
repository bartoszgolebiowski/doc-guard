# How It Works & Open-Source Architecture

DocGuard is built on a **Static → Agentic LLM → Static** pipeline designed to achieve `< 5%` False Positive Rate with minimal runtime dependencies.

## Open-Source Stack

| Component | Open-Source Engine / Standard | Role in DocGuard |
| --- | --- | --- |
| **Runtime & Language** | Node.js `>= 20` + TypeScript (ESM, strict mode) | Fast startup, native `fetch`, zero-ops local CLI & CI reuse |
| **OpenAPI Parsing** | [`yaml`](https://github.com/eemeli/yaml) (OpenAPI 3.0 & 3.1) | Parses both YAML and JSON specs (`maxAliasCount: 10,000` for Fern/generated specs) |
| **Glob Exclusions** | [`picomatch`](https://github.com/micromatch/picomatch) | Fast, cross-platform Windows/POSIX `--exclude` matching |
| **Testing** | [`vitest`](https://vitest.dev/) | Deterministic offline unit, integration, and 17-case golden-suite tests |
| **LLM Transport** | OpenAI-compatible Chat Completions API | Works with OpenAI, OpenRouter, Groq, Together, Ollama, and LiteLLM/Bedrock proxies |

---

## Stage 1: Deterministic Static Analysis (0 AI Calls)

1. **Fail-Fast OpenAPI Extraction (`src/core/contracts/`):**
   - Validates OpenAPI `3.0.x` / `3.1.x` (rejects Swagger 2.0 immediately with `SpecLoadError`).
   - Resolves internal (`#/...`) and local relative `$ref` pointers with a cycle guard (depth 6), RFC 3986 URI decoding, SSRF remote-ref blocking (`http://`/`https://`), and `realpathSync` symlink/path-traversal blocking.
   - Flattens `allOf`, preserves `oneOf`/`anyOf`, normalizes 3.0 `nullable: true` & 3.1 `type: ["T", "null"]`, merges path+operation parameters, resolves effective `security`, and strips prose-only `description`/`summary` noise.
2. **Zero-Config Doc Indexing (`src/core/docs/`):**
   - Recursively scans `.md`, `.mdx`, `llms.txt`, and `llms-full.txt` while skipping `node_modules/`, `.git/`, `dist/`, `build/`, `changelog/`, `blog/`, `upgrade-guides/`, `releases/`, and `CHANGELOG.md`.
   - Non-executing line-aware scanner handles Mintlify/Docusaurus/Fumadocs JSX tags safely without crashing, extracting multi-line `curl` commands (including `-G` GET inference vs. `-d` POST inference), raw HTTP blocks, `fetch`/`axios` calls, Markdown tables, and inline `METHOD /path` references with exact 1-based line numbers.
3. **Specificity Path Matching & Windowing (`src/core/matching/`):**
   - Strips `servers` base paths, matches concrete placeholders (`/v2/customers/cus_123` → `/customers/{id}`) with literal-over-parameter specificity (`/customers/search` never matches `/customers/{id}`), filters external third-party hosts, coalesces nearby hits (`<= 30` lines), slices verbatim `±30`-line excerpts, and balances check priority so unmatched-path bursts never starve executable `curl` checks.

---

## Stage 2: Agentic Verification Pipeline (`src/core/verifier/`)

1. **Detective Agent (+ Schema Repair Retry):**
   - Receives ONLY the minified, depth-pruned `ContractFact` (capped at 6 KB) + the isolated `±30`-line doc excerpt.
   - Enforces the **6-rule Non-Contradiction Allowlist** (ignores omitted optional fields, truncated JSON `...`, illustrative placeholders like `cus_123`/`<YOUR_API_KEY>`, unmentioned endpoints, conceptual prose, and external URLs).
   - Automatically retries once with error feedback if the LLM returns invalid JSON/schema.
2. **Adversarial Critic / Validator Agent:**
   - Triggered only on Detective flags; actively tries to **disprove** false positives (allowlist traps, historical/migration guides, or `oneOf` alternatives) and returns `APPROVE`, `REVISE` (with optional `omit_diff: true`), or `REJECT`.
3. **Hard Guardrails (`VERF-03` & `VERF-04`) + Self-Healing Snippet Retry:**
   - Discards any finding with final `confidence < 0.85`.
   - Verifies `original_snippet` appears **verbatim and exact-once** in the target file and does not drop Markdown headings or code fences (` ``` `). If non-unique, invokes a **Snippet Repair Agent** to expand by 2–5 surrounding context lines before re-validating (or falling back cleanly to explanation-only).

---

## Privacy & Zero Code Retention

- **No database, no telemetry, no hosted backend.**
- Only isolated `±30`-line excerpts and compact OpenAPI contract facts leave your machine to your configured BYOK LLM endpoint (never absolute local paths, never full repositories, never `.env` secrets).
