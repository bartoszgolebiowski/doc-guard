# Phase 3: Local CLI, Outreach Report & Trojan Horse Validation Gate - Context

**Gathered:** 2026-12-12
**Status:** Ready for execution (CLI & reporting code scope; human-in-the-loop Trojan Horse outreach stopped before live execution)

<domain>
## Phase Boundary

Deliver the zero-infrastructure local CLI (`docguard scan --spec <path> --docs <path>`) in `src/cli/` consuming `src/core/` with strict unidirectional dependency (`src/cli/` -> `src/core/`, never the reverse), supporting `--exclude`, `--dry-run`, `--max-checks`, `--output`, deterministic exit codes (`0` clean, `2` drift found, `1` fatal error), fail-fast spec validation, and the 60-second verifiable Markdown outreach report (`REPT-01`, `REPT-02`).

Human-in-the-loop Trojan Horse outreach execution on `>= 15` public API-first projects is prepared for human execution after code verification completes.
</domain>

<decisions>
## Implementation Decisions

- **D-17 (Zero-Dependency CLI Parser):** Parse `docguard scan` arguments using a clean, strict, zero-dependency parser (`src/cli/args.ts`) supporting `--spec`, `--docs`, repeatable `--exclude`, `--dry-run`, `--max-checks <N>`, `--output <file>`, `--help`, and `--version`. Reject unknown flags and missing required arguments with actionable usage errors and exit code `1`.
- **D-18 (Deterministic Exit Codes):** `0` = clean scan (0 confirmed findings) or successful `--dry-run`; `2` = drift found (`confirmedFindings > 0`); `1` = fatal input/runtime error (bad flags, `SpecLoadError`, missing docs directory, missing `DOCGUARD_API_KEY` on non-dry-run).
- **D-19 (60-Second Verifiable Markdown Report):** Render a clean, outreach-ready Markdown report (`src/cli/reporter.ts`) with top-level scan summary table, findings ordered by severity (`HIGH` → `MEDIUM` → `LOW`) and grouped by file, explicit `[Agent-Readiness]` badge on `llms.txt` / `llms-full.txt`, OpenAPI `contract_citation`, exact file/line ranges, explanation, and fenced before/after minimal diff previews (or clean explanation-only fallback note).
- **D-20 (Testable CLI Runner + Core Decoupling Check):** Export `runCli(argv, deps)` (`src/cli/run-scan.ts`) so end-to-end CLI tests run deterministically offline without live API keys, plus a subprocess smoke test executing `node dist/cli/index.js scan --dry-run` on fixtures and an architectural boundary test verifying `src/core/` has zero imports from `src/cli/`.
</decisions>
