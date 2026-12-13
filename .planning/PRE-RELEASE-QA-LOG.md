# Pre-Release Developer ↔ Strict Tester / Client QA Log (10 Iterations)

**Date:** 2026-12-13  
**Scope:** DocGuard MVP 0 (`v1.0` OpenAPI-Only Validation CLI)  
**Policy:** Fix every real MVP 0 pre-release blocker immediately with regression tests; explicitly defer GA/v1.1+ enhancements to avoid overcomplicating MVP 0.

## Summary

- **Iterations completed:** 10
- **MVP 0 issues caught & fixed:** 20 concrete bugs/edge-cases fixed with regression tests
- **GA / v1.1+ items intentionally deferred:** 11 (logged below, NOT built)
- **Final verification:** `npm run typecheck` (0 errors), `npm test` (31/31 passing across 7 suites), `npm run build` (0 warnings), `npm pack --dry-run` (50.7 kB clean tarball)

---

## Iteration-by-Iteration Audit & Triage

| Iter | Focus Area | MVP 0 Issues Caught & Fixed Now | Deferred to GA / v1.1+ (Not Overcomplicated) |
| --- | --- | --- | --- |
| **1** | **Real-World OpenAPI 3.0/3.1 Specs** | 1. RFC 3986 `%20` URI-decoding in JSON pointers (`ref-resolver.ts`)<br>2. Track `currentFile` (not `currentDir`) in `canonicalKey` to prevent false `CIRCULAR_REF` across sibling files<br>3. Block `file://` URI `$ref`s explicitly<br>4. Resolve only `paths` (not unused `components.schemas`) to avoid wasted CPU & false circular warnings<br>5. Locale-independent code-point sorting for params/bodies/responses (`extractor.ts`) | OpenAPI 3.1 `webhooks`, `discriminator` polymorphism, `$dynamicRef` / `patternProperties` |
| **2** | **`curl` & Code-Block Torture Test** | 6. Support `curl -G` / `--get` with `-d` as `GET` (prevented false `PATH_MATCH_METHOD_MISMATCH` on Stripe/Twilio docs)<br>7. Support Markdown tables & bold/code wrappers (``\| `POST` \| `/v2/customers` \|``) in `scanProseLine`<br>8. Support `${BASE_URL}/...` template literals in `fetch`/`axios` calls | Language-specific SDK AST method-to-endpoint inference (e.g. `stripe.customers.create`), `curl` heredocs |
| **3** | **Path Matching & FP Traps** | 9. Prevent bare root/marketing links on spec host (`https://api.acme.com/`, `/pricing`) without HTTP method from emitting noisy `UNMATCHED_SPEC_ORIGIN_PATH`<br>10. Verified stale version prefix (`POST https://api.acme.com/v1/customers`) is still captured cleanly | GraphQL / gRPC multi-host routing |
| **4** | **Verifier & LLM Client Robustness** | 11. Tolerate `null` `contract_citation`/`explanation` when `is_contradiction === false` (prevents avoidable `erroredPairs` across OpenRouter/Groq/Ollama)<br>12. Case-normalize `category` & `severity` (`high` → `HIGH`)<br>13. Handle `DOCGUARD_BASE_URL` already ending in `/chat/completions`<br>14. Bounded 1-retry on transient HTTP `429`/`502`/`503`/`504` | Circuit breakers, token-bucket rate limiters, multi-provider fallback pools |
| **5** | **Minimal Diff (`VERF-04`) Safety** | 15. Guard against dropping Markdown code fence delimiters (` ``` ` / `~~~`) which breaks MDX builds<br>16. Guard against deleting multi-line (`>=2` lines) blocks to empty string | Full AST-level MDX/JSX tag-balance verifier |
| **6** | **Large Repo & `llms-full.txt` Scale** | 17. Pre-compile `CompiledContractIndex` grouped by path segment count once per scan instead of rebuilding Maps/Sets per symbol (`300 endpoints × 10,000-line llms-full.txt` runs in `< 70ms`) | Worker threads / streaming file reader |
| **7** | **First-Time Client CLI UX** | 18. Fix `--max-checks -5` error message (shows invalid integer instead of misleading "missing value") & reject empty `--exclude=`<br>19. Fail fast on missing `DOCGUARD_API_KEY` immediately after spec validation (before scanning thousands of docs) | Interactive wizard / config file generator |
| **8** | **60s Outreach Report Quality** | 20. Dynamic backtick fence sizing (`computeSafeBacktickFence`) so snippets containing 4+ backticks never break GitHub Markdown rendering; surface `Oversized Files Skipped (>5 MB)` in Scan Summary when > 0 | SARIF/JSON/HTML report exporters, TUI progress bars |
| **9** | **Security, Privacy & Zero Retention** | 21. Harden `SYSTEM_PROMPT` against prompt injection inside untrusted docs/llms.txt; verified `absolutePath` never leaks in LLM prompts and `apiKey` never leaks in errors<br>22. Enforce `realpathSync` symlink-escape check in `ref-resolver.ts` | Enterprise proxy / custom CA bundles, SOC2 audit log shipping |
| **10** | **Packaging & Distribution** | 23. Added `"files": ["dist", "package.json"]`, typed `"exports"` (`types` + `default`) for MVP 1 GitHub Action reuse, and `"prepublishOnly"` guard; verified `npm pack --dry-run` produces a clean 50.7 kB tarball | Homebrew formula, standalone SEA binary, Docker image |
