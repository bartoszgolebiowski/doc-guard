::: info Snapshot Documentation (v1.0.0)
You are viewing the archived documentation snapshot for **v1.0.0**. [Switch to the latest documentation →](/)
:::
# How It Works & Open-Source Architecture

DocGuard is built on a **Static → Agentic LLM → Static** pipeline designed to achieve `< 5%` False Positive Rate with minimal runtime dependencies.

## Open-Source Stack

| Component | Open-Source Engine / Standard | Role in DocGuard |
| --- | --- | --- |
| **Runtime & Language** | Node.js `>= 20` + TypeScript (ESM, strict mode) | Fast startup, native `fetch`, zero-ops local CLI & CI reuse |
| **OpenAPI Parsing** | [`yaml`](https://github.com/eemeli/yaml) (OpenAPI 3.0 & 3.1) | Parses both YAML and JSON specs (`maxAliasCount: 10,000` for Fern/generated specs) |
| **Glob Exclusions** | [`picomatch`](https://github.com/micromatch/picomatch) | Fast, cross-platform Windows/POSIX `--exclude` matching |
| **Testing & Evals** | [`vitest`](https://vitest.dev/) + `scripts/eval-golden.mjs` | 56 offline unit/integration tests + 35-case boolean LLM golden eval suite & 4 CLI E2E checks |
| **LLM Transport** | OpenAI-compatible Chat Completions API | Works with OpenAI, OpenRouter, Groq, Together, Ollama, and LiteLLM/Bedrock proxies (with `Retry-After` backoff) |

---

## Stage 1: Deterministic Static Analysis (0 AI Calls)

1. **Fail-Fast OpenAPI Extraction & Diffing (`src/core/contracts/`):**
   - Validates OpenAPI `3.0.x` / `3.1.x` (including OpenAPI 3.1 `webhooks` and optional `--check-spec-prose` self-consistency checks; rejects Swagger 2.0 immediately with `SpecLoadError`).
   - Resolves internal (`#/...`) and local relative `$ref` pointers with a cycle guard (depth 6), RFC 3986 URI decoding, SSRF remote-ref blocking (`http://`/`https://`), and `realpathSync` symlink/path-traversal blocking.
   - Flattens `allOf`, preserves `oneOf`/`anyOf`, normalizes 3.0 `nullable: true` & 3.1 `type: ["T", "null"]`, merges path+operation parameters, and resolves effective `security`.
   - In `--base-spec` mode, deterministically diffs `base..head` contracts so **0 contract changes = 0 AI calls** and giant refactors (`> --max-changed-ops`) short-circuit cleanly.
2. **Zero-Config Doc & Agent-Context Indexing (`src/core/docs/`):**
   - Recursively scans `.md`, `.mdx`, `llms.txt`, `llms-full.txt`, and coding-agent context files (`CLAUDE.md`, `AGENTS.md`, `.cursorrules`, `.cursor/rules/*.mdc`, `.github/copilot-instructions.md`, `SKILL.md`) while skipping `node_modules/`, `.git/`, `dist/`, `build/`, `changelog/`, `blog/`, `upgrade-guides/`, `releases/`, and `CHANGELOG.md`.
   - Supports inline `docguard-ignore` / `docguard-ignore-next-line` / `docguard-ignore-start`..`end` suppressions deterministically (0 tokens spent).
   - Non-executing line-aware scanner handles Mintlify/Docusaurus/Fumadocs JSX tags safely without crashing, extracting multi-line `curl` commands (including `-G` GET inference vs. `-d` POST inference), raw HTTP blocks, `fetch`/`axios` calls, Markdown tables, and inline `METHOD /path` references with exact 1-based line numbers.
3. **Specificity Path Matching & Windowing (`src/core/matching/`):**
   - Strips `servers` base paths, matches concrete placeholders (`/v2/customers/cus_123` → `/customers/{id}`) with literal-over-parameter specificity (`/customers/search` never matches `/customers/{id}`), filters external third-party hosts and uncovered sibling API namespaces (e.g., `/rest/webhooks/1.0/*` when the spec owns `/rest/api/*`), attaches sibling sub-paths on HTTP method mismatches, coalesces nearby hits (`<= 30` lines), slices verbatim `±30`-line excerpts, and balances check priority so unmatched-path bursts never starve executable `curl` checks.

---

## Stage 2: Agentic Verification Pipeline (`src/core/verifier/`)

1. **Pre-LLM Secret Redaction (`SECR-01`) & FinOps Circuit Breaker:**
   - Deterministically redacts live-looking API keys, GitHub tokens, AWS keys, JWTs, and high-entropy Bearer tokens (`[REDACTED_BY_DOCGUARD]`) before any text leaves the runner, while preserving standard placeholders (`sk_test_*`, `YOUR_API_KEY`).
   - Enforces `--max-tokens` as a hard token circuit breaker across concurrent workers.
2. **Detective Agent (+ Schema Repair Retry):**
   - Receives ONLY the minified, depth-pruned `ContractFact` (capped at 6 KB) + the isolated `±30`-line doc excerpt.
   - Enforces the **8-rule Non-Contradiction Allowlist** (ignores omitted optional fields, truncated JSON `...`, illustrative placeholders, unmentioned endpoints, conceptual prose, external URLs, valid `serverBasePaths` prefixes, and OAuth authorize / `/openapi.json` URLs) and forbids cross-namespace swaps or migrations onto `deprecated: true` endpoints.
   - Automatically retries once with error feedback if the LLM returns invalid JSON/schema.
3. **Adversarial Critic Agent (or Optional `--deep` Tool-Calling Agent):**
   - **Default (`agentic`):** Triggered only on Detective flags; actively tries to **disprove** false positives (allowlist traps, historical/migration guides, or `oneOf` alternatives) and returns `APPROVE`, `REVISE` (with optional `omit_diff: true`), or `REJECT`.
   - **Deep Investigation (`--deep --max-steps N`):** Escalates flagged pairs to a zero-dependency tool-calling loop with explicit **Goal / Acceptance Criteria / Definition of Done** and 4 sandboxed read-only tools (`read_doc_lines`, `search_doc_file`, `lookup_openapi_operation`, `test_minimal_diff`) to inspect out-of-window migration banners, cross-check sibling OpenAPI operations, and programmatically verify `VERF-04` diffs before concluding.
4. **Hard Guardrails (`VERF-03` & `VERF-04`) + Self-Healing Snippet Retry:**
   - Discards any finding with final `confidence < 0.85`.
   - Verifies `original_snippet` appears **verbatim and exact-once** in the target file and does not drop Markdown headings or code fences (` ``` `). If non-unique, invokes a **Snippet Repair Agent** to expand by 2–5 surrounding context lines before re-validating (or falling back cleanly to explanation-only).

---

## Privacy & Zero Code Retention

- **No database, no telemetry, no hosted backend.**
- Only isolated `±30`-line excerpts and compact OpenAPI contract facts leave your machine to your configured BYOK LLM endpoint (never absolute local paths, never full repositories, never `.env` secrets).
