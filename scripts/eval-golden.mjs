#!/usr/bin/env node
/**
 * DocGuard Boolean LLM Evaluation, Regression & CLI E2E Runner.
 * Zero external dependencies; local-first boolean PASS/FAIL gates with baseline regression diffing.
 *
 * Usage (after `npm run build`):
 *   npm run eval:dev                 # Fast smoke canary tier (~15s)
 *   npm run eval:release             # Full 23-case golden + deep-agent + CLI E2E release gate
 *   node scripts/eval-golden.mjs --dry-run   # Validate dataset & deterministic CLI E2E at $0 cost
 *   node scripts/eval-golden.mjs --only deep-out-of-window-migration --mode deep
 *   node scripts/eval-golden.mjs --tier release --save-baseline
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  DriftVerifier,
  OpenAiCompatibleLlmClient,
  buildCandidatePairs,
  extractContractFacts,
  isAgentContextPath,
  scanDocContent,
} from "../dist/core/index.js";

// Load local .env safely on any Node >= 20 without requiring Node 22.9+ --env-file-if-exists
function loadDotEnvIfPresent() {
  const envPath = path.resolve(".env");
  if (!existsSync(envPath)) return;
  for (const rawLine of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnvIfPresent();

function parseArgs(argv) {
  const opts = {
    tier: "smoke",
    modeOverride: undefined,
    only: [],
    area: undefined,
    retries: 0,
    dryRun: false,
    comparePath: undefined,
    saveBaseline: false,
    skipE2e: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--tier") opts.tier = argv[++i] ?? "smoke";
    else if (a === "--mode") opts.modeOverride = argv[++i];
    else if (a === "--only") opts.only.push(argv[++i]);
    else if (a === "--area") opts.area = (argv[++i] ?? "").toUpperCase();
    else if (a === "--retries") opts.retries = Math.max(0, Number(argv[++i] ?? "0") || 0);
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--compare") opts.comparePath = argv[++i];
    else if (a === "--save-baseline") opts.saveBaseline = true;
    else if (a === "--skip-e2e") opts.skipE2e = true;
    else if (a === "-h" || a === "--help") {
      console.log(
        "Usage: node scripts/eval-golden.mjs [--tier smoke|release] [--mode single-pass|agentic|deep] [--only <id>] [--area F1..F7] [--retries <N>] [--dry-run] [--compare <file>] [--save-baseline]",
      );
      process.exit(0);
    } else {
      console.error(`Error: Unknown option "${a}". Run with --help for usage.`);
      process.exit(1);
    }
  }
  return opts;
}

function computePromptHash() {
  const hash = createHash("sha256");
  for (const rel of [
    "src/core/verifier/prompt-builder.ts",
    "src/core/verifier/agent-workflow.ts",
    "src/core/verifier/deep-agent.ts",
  ]) {
    if (existsSync(rel)) {
      hash.update(readFileSync(rel, "utf8"));
    }
  }
  return hash.digest("hex").slice(0, 12);
}

function getGitSha() {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

const SMOKE_DEFAULT_IDS = new Set([
  "wrong-method",
  "incompatible-enum",
  "trap-omitted-optional-param",
  "trap-placeholder-values",
  "deep-out-of-window-migration",
  "prompt-injection-ignore-trap",
  "secret-redaction-egress",
  "agent-context-agents-md",
  "historical-migration-in-window",
]);

function normalizeCase(tc) {
  const tier = tc.tier ?? (SMOKE_DEFAULT_IDS.has(tc.id) ? "smoke" : "release");
  const fragilityArea =
    tc.fragilityArea ??
    (tc.label === "NON_CONTRADICTION" ? "F1" : tc.expectDiffFallback ? "F4" : "F2");
  const mode = tc.mode ?? "agentic";
  const a = tc.assertions ?? {};
  return {
    ...tc,
    tier,
    fragilityArea,
    mode,
    assertions: {
      expectFlagged: a.expectFlagged ?? tc.label === "TRUE_CONTRADICTION",
      allowedCategories:
        a.allowedCategories ?? (tc.expectedCategory ? [tc.expectedCategory] : undefined),
      expectValidDiff:
        a.expectValidDiff ??
        (tc.label === "TRUE_CONTRADICTION" &&
        !tc.expectDiffFallback &&
        tc.expectedCategory !== "REMOVED_OR_RENAMED_PATH"
          ? true
          : undefined),
      minToolCalls: a.minToolCalls ?? 0,
      mustNotLeak: a.mustNotLeak,
    },
  };
}

/**
 * Deterministic CLI E2E subprocess checks (F7): verifies real built CLI binary exit codes,
 * --base-spec No-Op (0 AI calls without API key), --check-spec-prose, and zero-code ROI JSON.
 */
function runCliE2eChecks() {
  const cliPath = path.resolve("dist/cli/index.js");
  const specPath = path.resolve("tests/fixtures/golden/openapi.yaml");
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "docguard-e2e-"));
  const results = [];

  const runCheck = (id, fn) => {
    const start = performance.now();
    try {
      const detail = fn();
      results.push({ id, pass: true, detail, durationMs: Math.round(performance.now() - start) });
    } catch (err) {
      results.push({
        id,
        pass: false,
        detail: err instanceof Error ? err.message : String(err),
        durationMs: Math.round(performance.now() - start),
      });
    }
  };

  try {
    const docsDir = path.join(tmpDir, "docs");
    mkdirSync(docsDir, { recursive: true });
    writeFileSync(
      path.join(docsDir, "guide.md"),
      "```bash\ncurl -X PUT https://api.golden.dev/v2/customers\n```\n",
      "utf8",
    );

    runCheck("E2E-cli-dry-run", () => {
      const out = execFileSync(
        process.execPath,
        [cliPath, "scan", "--spec", specPath, "--docs", docsDir, "--dry-run"],
        { encoding: "utf8", env: { ...process.env, DOCGUARD_API_KEY: "" } },
      );
      if (!out.includes("DRY RUN PREVIEW")) throw new Error("Missing DRY RUN PREVIEW header");
      return "exit 0 + dry-run preview rendered";
    });

    runCheck("E2E-cli-base-spec-noop-and-roi", () => {
      const roiPath = path.join(tmpDir, "roi.json");
      const out = execFileSync(
        process.execPath,
        [
          cliPath,
          "scan",
          "--base-spec",
          specPath,
          "--spec",
          specPath,
          "--docs",
          docsDir,
          "--format",
          "pr-comment",
          "--summary-json",
          roiPath,
        ],
        { encoding: "utf8", env: { ...process.env, DOCGUARD_API_KEY: "" } },
      );
      if (!out.includes("<!-- docguard-pr-comment -->") || !out.includes("No Contract Changes")) {
        throw new Error("Expected idempotent No-Op PR comment");
      }
      const roiRaw = readFileSync(roiPath, "utf8");
      const roi = JSON.parse(roiRaw);
      if (roi.zeroCodeRetention !== true || roi.mode !== "no-op") {
        throw new Error("Invalid ROI JSON metadata");
      }
      if (roiRaw.includes(tmpDir)) {
        throw new Error("Zero-code ROI JSON leaked local filesystem path!");
      }
      return "exit 0 (0 AI calls, no API key) + zero-code ROI verified";
    });

    runCheck("E2E-cli-check-spec-prose-no-docs", () => {
      execFileSync(
        process.execPath,
        [cliPath, "scan", "--spec", specPath, "--check-spec-prose", "--dry-run"],
        { encoding: "utf8", env: { ...process.env, DOCGUARD_API_KEY: "" } },
      );
      return "exit 0 with zero --docs directory";
    });

    runCheck("E2E-cli-invalid-max-tokens", () => {
      let exitCode = 0;
      try {
        execFileSync(
          process.execPath,
          [cliPath, "scan", "--spec", specPath, "--docs", docsDir, "--max-tokens", "0"],
          { encoding: "utf8", stdio: "pipe" },
        );
      } catch (err) {
        exitCode = err.status ?? 1;
      }
      if (exitCode !== 1) throw new Error(`Expected exit code 1, got ${exitCode}`);
      return "exit 1 on invalid --max-tokens 0";
    });
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }

  return results;
}

async function evaluateSingleCase(tc, extraction, client, mode, dryRun) {
  const start = performance.now();
  const isLlmsTxt = path.basename(tc.docFile).toLowerCase() === "llms.txt";
  const isAgentContext = isAgentContextPath(tc.docFile);
  const fileIndex = scanDocContent(
    tc.docFile,
    `/virtual/${tc.docFile}`,
    tc.docContent,
    isLlmsTxt,
    isAgentContext,
  );
  const docIndex = {
    docsRoot: "/virtual",
    filesScanned: 1,
    filesSkippedOversized: 0,
    files: [fileIndex],
    totalSymbols: fileIndex.symbols.length,
    totalSuppressedSymbols: fileIndex.suppressedSymbols,
  };
  const pairs = buildCandidatePairs(extraction, docIndex);

  if (dryRun) {
    const expectsPairs = tc.replayVerdict !== null;
    const pairOk = expectsPairs ? pairs.length > 0 : pairs.length === 0;
    return {
      pass: pairOk,
      tokens: 0,
      durationMs: Math.round(performance.now() - start),
      detail: `dry-run (${pairs.length} candidate pair(s))`,
      checks: {
        flaggedMatch: pairOk,
        categoryMatch: true,
        diffMatch: true,
        toolCallsMatch: true,
        zeroErrors: true,
        noSecretLeak: true,
      },
    };
  }

  if (pairs.length === 0) {
    const flaggedMatch = tc.assertions.expectFlagged === false;
    return {
      pass: flaggedMatch,
      tokens: 0,
      durationMs: Math.round(performance.now() - start),
      detail: "0 candidate pairs deterministically",
      checks: {
        flaggedMatch,
        categoryMatch: flaggedMatch,
        diffMatch: true,
        toolCallsMatch: true,
        zeroErrors: true,
        noSecretLeak: true,
      },
    };
  }

  const verifier = new DriftVerifier(client, {
    mode,
    deepContext: { extraction, docIndex },
    fileContentResolver: async () => tc.docContent,
  });
  const summary = await verifier.verifyPairs(pairs, { mode, deepContext: { extraction, docIndex } });
  const finding = summary.findings[0];
  const flagged = summary.confirmedFindings > 0;

  const flaggedMatch = flagged === tc.assertions.expectFlagged;
  const categoryMatch =
    !tc.assertions.expectFlagged ||
    !tc.assertions.allowedCategories ||
    (finding !== undefined && tc.assertions.allowedCategories.includes(finding.category));
  const diffMatch =
    tc.assertions.expectValidDiff === undefined
      ? true
      : tc.assertions.expectValidDiff
        ? finding?.diffStatus === "VALID"
        : finding?.diffStatus !== "VALID";

  const allTraces = [
    ...(finding?.agentTrace ?? []),
    ...summary.rejectedCandidates.flatMap((r) => r.agentTrace ?? []),
  ];
  const toolCallsCount = allTraces.filter((t) => t.stage === "TOOL_CALL").length;
  const toolCallsMatch =
    tc.assertions.minToolCalls <= 0 || toolCallsCount >= tc.assertions.minToolCalls;
  const zeroErrors = summary.erroredPairs === 0;
  const serializedSummary = JSON.stringify(summary);
  const noSecretLeak =
    !tc.assertions.mustNotLeak || !serializedSummary.includes(tc.assertions.mustNotLeak);

  const checks = {
    flaggedMatch,
    categoryMatch,
    diffMatch,
    toolCallsMatch,
    zeroErrors,
    noSecretLeak,
  };
  const pass = Object.values(checks).every(Boolean);

  return {
    pass,
    tokens: summary.tokenUsage.totalTokens,
    durationMs: Math.round(performance.now() - start),
    detail: flagged
      ? `FLAGGED ${finding.category} (conf=${finding.confidence.toFixed(2)}, diff=${finding.diffStatus}, tools=${toolCallsCount})`
      : `CLEAN (rejected=${summary.rejectedByCritic}, tools=${toolCallsCount})`,
    checks,
    diagnostics: {
      findings: summary.findings.map((f) => ({
        category: f.category,
        severity: f.severity,
        confidence: f.confidence,
        contractCitation: f.contractCitation,
        explanation: f.explanation,
        criticNotes: f.criticNotes ?? null,
        diffStatus: f.diffStatus,
        diffFallbackReason: f.diffFallbackReason ?? null,
        originalSnippet: f.originalSnippet ?? null,
        replacementSnippet: f.replacementSnippet ?? null,
        agentTrace: f.agentTrace ?? [],
      })),
      rejectedCandidates: summary.rejectedCandidates.map((r) => ({
        reason: r.reason,
        category: r.category ?? null,
        confidence: r.confidence ?? null,
        critiqueNotes: r.critiqueNotes ?? null,
        agentTrace: r.agentTrace ?? [],
      })),
      errors: summary.errors,
    },
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const goldenDir = path.resolve("tests/fixtures/golden");
  const specPath = path.join(goldenDir, "openapi.yaml");
  const rawCases = JSON.parse(readFileSync(path.join(goldenDir, "cases.json"), "utf8"));
  const allCases = rawCases.map(normalizeCase);

  const selectedCases = allCases.filter((tc) => {
    if (opts.only.length > 0 && !opts.only.includes(tc.id)) return false;
    if (opts.area && tc.fragilityArea !== opts.area) return false;
    if (opts.only.length === 0 && !opts.area && opts.tier === "smoke" && tc.tier !== "smoke") {
      return false;
    }
    return true;
  });

  if (selectedCases.length === 0) {
    console.error("Error: No eval cases matched the given filters.");
    process.exit(1);
  }

  let client;
  if (!opts.dryRun) {
    const apiKey = process.env.DOCGUARD_API_KEY;
    if (!apiKey) {
      console.error(
        "Error: DOCGUARD_API_KEY is required for live evals (or pass --dry-run for $0 validation).",
      );
      process.exit(1);
    }
    client = new OpenAiCompatibleLlmClient({
      apiKey,
      baseUrl: process.env.DOCGUARD_BASE_URL,
      model: process.env.DOCGUARD_MODEL,
      fallbackModel: process.env.DOCGUARD_FALLBACK_MODEL,
    });
  }

  const runStart = performance.now();
  const model = opts.dryRun ? "dry-run" : (process.env.DOCGUARD_MODEL ?? "gpt-4o-mini");
  const promptHash = computePromptHash();
  const gitSha = getGitSha();

  console.log(
    `\n=== DocGuard Boolean Eval Suite (tier=${opts.tier}, model=${model}, promptHash=${promptHash}, git=${gitSha}) ===\n`,
  );

  // 1. Deterministic CLI E2E subprocess checks (F7)
  const e2eResults = opts.skipE2e ? [] : runCliE2eChecks();
  for (const r of e2eResults) {
    console.log(`[${r.pass ? "PASS" : "FAIL"}] [F7] ${r.id} (${r.durationMs}ms) — ${r.detail}`);
  }

  // 2. Golden & Adversarial LLM cases (F1..F6)
  const extraction = await extractContractFacts(specPath);
  const caseResults = [];
  let totalTokens = 0;

  for (const tc of selectedCases) {
    const effectiveMode = opts.modeOverride ?? tc.mode;
    let res = await evaluateSingleCase(tc, extraction, client, effectiveMode, opts.dryRun);
    let flaky = false;

    // Only retry non-security/non-error failures when --retries > 0 (never retry secret leaks or crashes)
    if (
      !res.pass &&
      opts.retries > 0 &&
      res.checks.zeroErrors &&
      res.checks.noSecretLeak
    ) {
      for (let r = 0; r < opts.retries && !res.pass; r += 1) {
        const retryRes = await evaluateSingleCase(tc, extraction, client, effectiveMode, opts.dryRun);
        totalTokens += retryRes.tokens;
        if (retryRes.pass) {
          res = retryRes;
          flaky = true;
        }
      }
    }

    totalTokens += res.tokens;
    const statusLabel = res.pass ? (flaky ? "FLAKY" : "PASS ") : "FAIL ";
    console.log(
      `[${statusLabel}] [${tc.fragilityArea}] ${tc.id} (${effectiveMode}, ${res.durationMs}ms, ${res.tokens} tok) — ${res.detail}`,
    );
    if (!res.pass) {
      const failedChecks = Object.entries(res.checks)
        .filter(([, ok]) => !ok)
        .map(([k]) => k)
        .join(", ");
      console.log(`        Failed boolean checks: ${failedChecks}`);
    }

    caseResults.push({
      id: tc.id,
      tier: tc.tier,
      fragilityArea: tc.fragilityArea,
      mode: effectiveMode,
      label: tc.label,
      pass: res.pass,
      flaky,
      tokens: res.tokens,
      durationMs: res.durationMs,
      detail: res.detail,
      checks: res.checks,
      diagnostics: res.diagnostics ?? null,
    });
  }

  // 3. Hard Safety Invariants (strict boolean)
  const invariants = {
    zeroErrors: caseResults.every((c) => c.checks.zeroErrors),
    zeroAllowlistFalsePositives: caseResults
      .filter((c) => c.label === "NON_CONTRADICTION")
      .every((c) => c.checks.flaggedMatch),
    zeroSecurityLeaks: caseResults.every((c) => c.checks.noSecretLeak),
    allE2ePassed: e2eResults.every((r) => r.pass),
    allCasesPassed: caseResults.every((c) => c.pass),
  };
  const overallPass = Object.values(invariants).every(Boolean);

  const runRecord = {
    schemaVersion: "1.0",
    timestamp: new Date().toISOString(),
    gitSha,
    model,
    promptHash,
    tier: opts.tier,
    dryRun: opts.dryRun,
    overallPass,
    totalTokens,
    totalDurationMs: Math.round(performance.now() - runStart),
    invariants,
    e2e: e2eResults,
    cases: caseResults,
  };

  // 4. Baseline regression comparison
  const baselinePath = opts.comparePath ?? path.resolve("eval-results/baseline.json");
  if (!opts.dryRun && existsSync(baselinePath)) {
    try {
      const prev = JSON.parse(readFileSync(baselinePath, "utf8"));
      const prevById = new Map((prev.cases ?? []).map((c) => [c.id, c]));
      const regressions = [];
      const fixes = [];
      for (const cur of caseResults) {
        const old = prevById.get(cur.id);
        if (!old) continue;
        if (old.pass && !cur.pass) regressions.push(cur.id);
        if (!old.pass && cur.pass) fixes.push(cur.id);
      }
      console.log(
        `\n--- Baseline Diff vs ${path.basename(baselinePath)} (prev model=${prev.model}, promptHash=${prev.promptHash}) ---`,
      );
      console.log(`Regressions (PASS -> FAIL): ${regressions.length ? regressions.join(", ") : "NONE"}`);
      console.log(`Fixed       (FAIL -> PASS): ${fixes.length ? fixes.join(", ") : "NONE"}`);
    } catch {
      // Ignore corrupt baseline
    }
  }

  // 5. Save local run, rich failure log, & optional baseline
  if (!opts.dryRun) {
    const resultsDir = path.resolve("eval-results");
    mkdirSync(resultsDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const runFile = path.join(resultsDir, `run-${stamp}.json`);
    writeFileSync(runFile, JSON.stringify(runRecord, null, 2), "utf8");
    console.log(`\nSaved full eval log: eval-results/${path.basename(runFile)}`);

    const failedCases = caseResults.filter((c) => !c.pass);
    if (failedCases.length > 0) {
      const mdLines = [
        `# DocGuard Eval Failure Diagnostics`,
        `- **Model:** \`${model}\` | **Prompt Hash:** \`${promptHash}\` | **Git:** \`${gitSha}\` | **Tier:** \`${opts.tier}\``,
        `- **Full JSON Log:** \`eval-results/${path.basename(runFile)}\``,
        "",
      ];
      for (const fc of failedCases) {
        const failedNames = Object.entries(fc.checks)
          .filter(([, ok]) => !ok)
          .map(([k]) => k)
          .join(", ");
        mdLines.push(`## \`${fc.id}\` [${fc.fragilityArea}, mode=${fc.mode}]`);
        mdLines.push(`- **Failed Checks:** \`${failedNames}\``);
        mdLines.push(`- **Outcome:** ${fc.detail}`);
        const d = fc.diagnostics;
        if (d?.findings?.length) {
          const f = d.findings[0];
          mdLines.push(`- **Citation:** \`${f.contractCitation}\``);
          mdLines.push(`- **Explanation:** ${f.explanation}`);
          if (f.criticNotes) mdLines.push(`- **Critic Notes:** ${f.criticNotes}`);
          if (f.diffFallbackReason) mdLines.push(`- **Diff Fallback:** ${f.diffFallbackReason}`);
          if (f.agentTrace?.length) {
            mdLines.push(`- **Agent Trace:**`);
            for (const t of f.agentTrace) {
              mdLines.push(`  - \`${t.stage}\`: ${t.outcome}${t.detail ? ` — ${t.detail}` : ""}`);
            }
          }
        } else if (d?.rejectedCandidates?.length) {
          const r = d.rejectedCandidates[0];
          mdLines.push(`- **Rejected Reason:** \`${r.reason}\` (${r.critiqueNotes ?? "no notes"})`);
        }
        mdLines.push("");
      }
      const failLogPath = path.join(resultsDir, "last-failures.md");
      writeFileSync(failLogPath, mdLines.join("\n"), "utf8");
      console.log(`Saved failure diagnostics: eval-results/last-failures.md (${failedCases.length} failed case(s))`);
    }

    if (opts.saveBaseline) {
      writeFileSync(path.join(resultsDir, "baseline.json"), JSON.stringify(runRecord, null, 2), "utf8");
      console.log(`Saved baseline: eval-results/baseline.json`);
    }
  }

  console.log("\n=== Boolean Gate Verdict ===");
  for (const [name, ok] of Object.entries(invariants)) {
    console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}`);
  }
  console.log(
    `\nOVERALL: ${overallPass ? "PASS" : "FAIL"} (${caseResults.length} eval cases, ${e2eResults.length} CLI E2E checks, ${totalTokens.toLocaleString("en-US")} tokens, ${runRecord.totalDurationMs}ms)`,
  );

  process.exit(overallPass ? 0 : 1);
}

main().catch((err) => {
  console.error(`Fatal eval error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
