---
name: docguard-pr-fixer
description: Turn a DocGuard audit report (report.agent.json or report.md) into a surgical, high-confidence Pull Request fixing verified OpenAPI-to-documentation contradictions in a target docs repository. Use when the user provides a DocGuard report and wants to apply high-confidence fixes and open a clean PR with OpenAPI evidence, Critic insights, and a CI pipeline outreach note.
---

# DocGuard PR Fixer Skill

Turn a DocGuard audit report into a surgical, maintainer-respectful Pull Request fixing **only high-confidence (`HIGH` severity, `>= 0.85` confidence)** verified OpenAPI-to-documentation contradictions.

## Inputs Required
- **DocGuard Report:** Path to `report.agent.json` (preferred — contains exact line ranges, minimal diffs, Critic notes, and `agentFixPrompt`) or `report.md`.
- **Target Docs Repository:** Local path (or forked clone) of the documentation repository to patch.

## Strict Execution Procedure

### 1. Filter to High-Confidence Findings Only
- Read `report.agent.json` (or `report.md`).
- **Keep ONLY** findings where:
  - `severity === "HIGH"`
  - `confidence >= 0.85`
- **Discard** all `MEDIUM`/`LOW` findings, `rejectedCandidates`, and `verificationErrors`.
- Keep PR scope surgical (**1–3 high-impact fixes per PR**) so maintainers can review and merge in under 60 seconds.

### 2. Independently Verify Every Candidate in Local Files
Before editing a single line:
1. Open each finding's `location.relativePath` around `symbolStartLine..symbolEndLine`.
2. Verify the excerpt is a **live developer/agent example** (not a historical changelog, v1→v2 upgrade guide, or intentional placeholder).
3. Double-check `contractCitation`, `explanation`, and `criticNotes`:
   - If the finding is an `UNMATCHED_SPEC_ORIGIN_PATH` where the endpoint likely exists in production and only the OpenAPI spec is missing it, **do NOT delete the doc example** — either skip it or note it as a spec-sync issue instead of breaking working docs.
   - If `patch.status === "VALID"`, verify `patch.originalSnippet` appears verbatim at the target location.

### 3. Apply Minimal Surgical Fixes
- Apply **only** the minimal fix for each verified finding:
  - Prefer exact `patch.originalSnippet` → `patch.replacementSnippet` replacement when `patch.status === "VALID"`.
  - When `patch.status !== "VALID"`, craft the smallest possible edit following `explanation`, `criticNotes`, and `contractCitation`.
- **Never** rewrite unrelated prose, change formatting/whitespace outside the fix, or touch unrelated files.
- Run `git diff` to verify every changed line is strictly necessary. Run repo docs lint/build commands if available.

### 4. Commit & Prepare Pull Request
- Create a clean branch: `git checkout -b fix/docs-openapi-contract-drift`.
- Commit with a clear, concise message (e.g., `docs: align API examples with OpenAPI contract`).
- **Human-in-the-loop gate:** Show the user the exact `git diff` and drafted PR title/body and confirm before running `git push` / `gh pr create` against an external repository (unless the user explicitly authorized direct PR creation).

### 5. Pull Request Body Template
Use this exact structure — lead with concrete technical value and OpenAPI proof, keep the CI note subtle at the very end:

```markdown
## Summary

Fixes <N> high-confidence mismatch(es) between the documentation examples and the OpenAPI specification (`<specFilename>`).

## Changes & OpenAPI Proof

### 1. `<filePath>` (L<startLine>–L<endLine>)
- **Category:** `<category>` (`HIGH` severity, `<confidence>%` confidence)
- **OpenAPI Contract Citation:** `<contractCitation>`
- **Issue:** <explanation>
- **Reviewer Insights:** <criticNotes>

```diff
- <original line(s)>
+ <replacement line(s)>
```

*(Repeat for each verified HIGH-confidence fix included in this PR.)*

## Verification
- Verified each change directly against `<specFilename>` and confirmed minimal diff with zero unrelated prose edits.
- <Local docs lint/build check result, if run>

---
*Spotted with DocGuard (OpenAPI-to-docs drift validator). This tool can also be connected to CI/CD pipelines to detect documentation drift automatically on PRs — feel free to reach me via DM or `bartosz.golebiowski24@gmail.com` if you'd like to try it.*
```
