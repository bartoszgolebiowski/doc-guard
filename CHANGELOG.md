# Changelog

All notable changes to DocGuard will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-13

### Added
- **Deterministic OpenAPI 3.0 / 3.1 Extraction:** Parses YAML/JSON specs (including OpenAPI 3.1 `webhooks` and bounded `$ref` resolution) with zero hosted backend.
- **Zero-Config Cross-Repo Doc & Agent-Context Discovery:** Automatically scans `.md`, `.mdx`, `llms.txt`, `llms-full.txt`, `CLAUDE.md`, `AGENTS.md`, `.cursorrules`, `.cursor/rules/*.mdc`, `.github/copilot-instructions.md`, and `SKILL.md` with no manual mapping files.
- **Specificity Path Matcher:** Literal-over-parameter matching, sibling API namespace filtering (preventing closed-world false positives across separate namespaces), sibling sub-path matching on HTTP method mismatches, and inline `docguard-ignore` suppressions.
- **Multi-Stage Agentic Verification (`Detective → Adversarial Critic → Static Minimal Diff`):**
  - Strict Non-Contradiction Allowlist and `>= 0.85` confidence gate.
  - Verbatim exact-once Minimal Diff guard with self-healing snippet repair.
  - Optional `--deep` tool-calling Deep Investigation Agent (Goal / AC / DoD loop with 4 read-only sandboxed tools and programmatic `VERF-04` gate).
  - Optional `--check-spec-prose` mode to audit OpenAPI descriptions/examples against their own schemas.
- **CI/CD & Enterprise Guardrails:**
  - Incremental `base..head` OpenAPI diffing (`--base-spec`) with 0-AI-call No-Op and Giant-PR guardrail (`--max-changed-ops`).
  - Pre-LLM secret redaction (`[REDACTED_BY_DOCGUARD]`) and FinOps token circuit breaker (`--max-tokens`).
  - Multi-spec config (`--config docguard.config.json`) and HTTP `Retry-After` rate-limit handling (`DOCGUARD_MAX_RETRIES`, `DOCGUARD_TIMEOUT_MS`).
  - Composite GitHub Action (`action.yml`) with idempotent PR comments (`--format pr-comment`), SARIF 2.1.0 (`--format sarif`), offline HTML dashboard (`--report-dir`), Agent JSON, and zero-code ROI summary (`--summary-json`).
- **Boolean Golden Eval Suite (`scripts/eval-golden.mjs`):** 35-case synthetic + real-world regression suite (including Atlassian Jira Cloud v3 cases) plus 4 CLI E2E checks.
