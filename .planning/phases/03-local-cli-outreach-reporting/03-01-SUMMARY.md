---
phase: 03-local-cli-outreach-reporting
plan: 01
status: complete
completed: 2026-12-12
requirements: [REPT-01, REPT-02]
---

# Plan 03-01 Summary: Local CLI (`docguard scan`) & 60-Second Outreach Report

## Delivered
- Implemented zero-dependency CLI argument parser (`src/cli/args.ts`) for `docguard scan --spec <path> --docs <path>` supporting repeatable `--exclude <glob>`, `--dry-run`, `--max-checks <N>`, `--output <file>`, `--help`, and `--version`.
- Implemented 60-second verifiable Markdown drift report renderer (`src/cli/reporter.ts`) with Scan Summary table, severity-ordered & file-grouped findings, `[Agent-Readiness]` badge for `llms.txt` / `llms-full.txt`, OpenAPI `contract_citation`, fenced before/after minimal diff previews, `VERF-04` explanation-only fallback notes, extraction warnings, and isolated verification errors.
- Implemented testable CLI runner (`src/cli/run-scan.ts`) and executable entrypoint (`src/cli/index.ts`) with deterministic exit codes (`0` clean / dry-run, `2` drift found, `1` fatal error) and fail-fast `SpecLoadError` handling.
- Added CLI unit/E2E tests and `REPT-02` architectural boundary assertion in `tests/cli/cli.test.ts` verifying `src/core/` has zero imports from `src/cli/`.
- Smoke-tested built binary (`node dist/cli/index.js scan --spec tests/fixtures/openapi/acme-v31.yaml --docs tests/fixtures/docs --exclude "v1/**" --dry-run`) exiting `0` with expected Markdown output.

## Verification
- `npm run typecheck`: 0 errors
- `npm test`: 25/25 tests passing across 7 test files
- `npm run build`: clean compilation to `dist/`
- Next step (human-in-the-loop): Execute Phase 3 Go/No-Go Trojan Horse outreach campaign on `>= 15` public API-first projects.
