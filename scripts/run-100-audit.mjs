#!/usr/bin/env node
/**
 * High-throughput 2-stage batch auditor for 100 public API repos (`scripts/targets-100.json`):
 *   Stage 1 (Parallel Dry-Run, concurrency=6): downloads OpenAPI spec + sparse-clones docs + runs `--dry-run`
 *   Stage 2 (Parallel Live Agentic, concurrency=3): runs DocGuard live agentic audit on all repos with >= 1 candidate pairs
 *
 * Outputs:
 *   reports/batch-100/<slug>/{report.md, report.html, report.agent.json}
 *   reports/batch-100/summary.json
 */
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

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

const ROOT = path.resolve(".");
const CACHE_DIR = path.join(ROOT, ".audit-cache");
const OUT_DIR = path.join(ROOT, "reports", "batch-100");
const CLI_ENTRY = path.join(ROOT, "dist", "cli", "index.js");
const TARGETS_PATH = path.join(ROOT, "scripts", "targets-100.json");

const argv = process.argv.slice(2);
const dryRunOnly = argv.includes("--dry-run-only");
const readFlag = (name, def) => {
  const idx = argv.indexOf(name);
  return idx >= 0 && argv[idx + 1] ? argv[idx + 1] : def;
};
const maxChecks = readFlag("--max-checks", "6");
const maxTokens = readFlag("--max-tokens", "60000");
const liveConcurrency = Number(readFlag("--live-concurrency", "4"));
const maxLiveTargets = Number(readFlag("--max-live-targets", "100"));

mkdirSync(CACHE_DIR, { recursive: true });
mkdirSync(OUT_DIR, { recursive: true });

async function downloadText(url, destPath) {
  if (existsSync(destPath)) return;
  const res = await fetch(url, {
    headers: { "User-Agent": "DocGuard-Batch100/1.0" },
    redirect: "follow",
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  const text = await res.text();
  mkdirSync(path.dirname(destPath), { recursive: true });
  writeFileSync(destPath, text, "utf8");
}

async function ensureDocs(target, targetCache) {
  if (target.llmsTxtUrl) {
    const llmsDir = path.join(targetCache, "llms-docs");
    await downloadText(target.llmsTxtUrl, path.join(llmsDir, "llms-full.txt"));
    return llmsDir;
  }
  const repoDir = path.join(targetCache, "docs-repo");
  const subdir = target.docsSubdir || ".";
  if (!existsSync(repoDir)) {
    mkdirSync(path.dirname(repoDir), { recursive: true });
    if (subdir !== ".") {
      await execFileAsync(
        "git",
        [
          "-c",
          "core.longpaths=true",
          "clone",
          "--depth",
          "1",
          "--filter=blob:none",
          "--sparse",
          target.docsRepo,
          repoDir,
        ],
        { timeout: 60_000, maxBuffer: 10 * 1024 * 1024 },
      );
      await execFileAsync(
        "git",
        ["-c", "core.longpaths=true", "-C", repoDir, "sparse-checkout", "set", subdir],
        { timeout: 45_000, maxBuffer: 10 * 1024 * 1024 },
      );
    } else {
      await execFileAsync(
        "git",
        ["-c", "core.longpaths=true", "clone", "--depth", "1", target.docsRepo, repoDir],
        { timeout: 75_000, maxBuffer: 10 * 1024 * 1024 },
      );
    }
  }
  return subdir !== "." ? path.join(repoDir, subdir) : repoDir;
}

async function runDocGuardCli(args) {
  try {
    await execFileAsync(process.execPath, [CLI_ENTRY, ...args], {
      timeout: 180_000,
      maxBuffer: 20 * 1024 * 1024,
      env: process.env,
    });
    return 0;
  } catch (err) {
    if (err && typeof err.code === "number" && err.code === 2) {
      return 2; // Drift found
    }
    throw new Error(err?.stderr?.toString().slice(0, 240) || err?.message || String(err));
  }
}

async function runPool(items, concurrency, fn) {
  let idx = 0;
  const out = new Array(items.length);
  const worker = async () => {
    while (idx < items.length) {
      const i = idx++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return out;
}

async function main() {
  const targets = JSON.parse(readFileSync(TARGETS_PATH, "utf8"));
  console.log(`=== Stage 1: Parallel Dry-Run across ${targets.length} targets ===`);

  let dryDone = 0;
  const dryResults = await runPool(targets, 6, async (target) => {
    const targetCache = path.join(CACHE_DIR, target.slug);
    const specDest = path.join(targetCache, target.specFilename || "openapi.yaml");
    const dryJsonPath = path.join(OUT_DIR, `${target.slug}.dry.json`);

    try {
      await downloadText(target.specUrl, specDest);
      const docsPath = await ensureDocs(target, targetCache);
      if (!existsSync(docsPath)) throw new Error(`Docs path missing: ${docsPath}`);

      const args = [
        "scan",
        "--spec",
        specDest,
        "--docs",
        docsPath,
        "--dry-run",
        "--format",
        "agent-json",
        "--output",
        dryJsonPath,
      ];
      for (const ex of target.exclude || []) args.push("--exclude", ex);

      await runDocGuardCli(args);
      const report = JSON.parse(readFileSync(dryJsonPath, "utf8"));
      dryDone += 1;
      const pairs = report.summary?.candidatePairsFound ?? 0;
      const facts = report.summary?.contractFactsExtracted ?? 0;
      const files = report.summary?.filesScanned ?? 0;
      if (pairs > 0) {
        console.log(
          `  [DRY ${String(dryDone).padStart(3, "0")}/${targets.length}] ${target.slug}: ${facts} facts, ${files} files, ${pairs} pairs`,
        );
      }
      return {
        target,
        specDest,
        docsPath,
        status: "OK",
        facts,
        files,
        pairs,
      };
    } catch (err) {
      dryDone += 1;
      return {
        target,
        status: "ERR",
        error: err instanceof Error ? err.message : String(err),
        facts: 0,
        files: 0,
        pairs: 0,
      };
    }
  });

  const okDry = dryResults.filter((r) => r.status === "OK");
  const withPairs = okDry
    .filter((r) => r.pairs > 0)
    .sort((a, b) => b.pairs - a.pairs)
    .slice(0, maxLiveTargets);

  console.log(
    `\nStage 1 Complete: ${okDry.length}/${targets.length} succeeded, ${withPairs.length} targets have >= 1 candidate pairs.\n`,
  );

  if (dryRunOnly) {
    writeFileSync(
      path.join(OUT_DIR, "summary.json"),
      JSON.stringify({ stage: "dry-run-only", total: targets.length, ok: okDry.length, withPairs: withPairs.length, dryResults }, null, 2),
      "utf8",
    );
    return;
  }

  console.log(
    `=== Stage 2: Parallel Live Agentic Audit across ${withPairs.length} targets (--max-checks=${maxChecks}, --max-tokens=${maxTokens}, concurrency=${liveConcurrency}) ===`,
  );

  let liveDone = 0;
  const liveResults = await runPool(withPairs, liveConcurrency, async (item) => {
    const { target, specDest, docsPath } = item;
    const reportDir = path.join(OUT_DIR, target.slug);
    const cacheFile = path.join(CACHE_DIR, target.slug, "batch100.cache.json");
    const agentJsonPath = path.join(reportDir, "report.agent.json");

    try {
      // Reuse already-completed live report if present
      if (!existsSync(agentJsonPath)) {
        const args = [
          "scan",
          "--spec",
          specDest,
          "--docs",
          docsPath,
          "--max-checks",
          String(maxChecks),
          "--max-tokens",
          String(maxTokens),
          "--concurrency",
          "3",
          "--cache",
          cacheFile,
          "--report-dir",
          reportDir,
        ];
        for (const ex of target.exclude || []) args.push("--exclude", ex);
        await runDocGuardCli(args);
      }

      const report = JSON.parse(readFileSync(agentJsonPath, "utf8"));
      liveDone += 1;
      const confirmed = report.summary?.confirmedFindings ?? 0;
      const high = report.summary?.severityBreakdown?.HIGH ?? 0;
      const rejected = report.summary?.rejectedByCritic ?? 0;
      const tokens = report.summary?.tokenUsage?.totalTokens ?? 0;
      console.log(
        `  [LIVE ${String(liveDone).padStart(2, "0")}/${withPairs.length}] ${target.slug}: ${confirmed} findings (HIGH=${high}), ${rejected} critic-rejected, ${tokens} tok`,
      );
      return {
        slug: target.slug,
        name: target.name,
        status: "OK",
        pairs: item.pairs,
        confirmed,
        high,
        rejected,
        tokens,
      };
    } catch (err) {
      liveDone += 1;
      console.log(
        `  [LIVE ${String(liveDone).padStart(2, "0")}/${withPairs.length}] ${target.slug}: ERROR (${(err?.message || String(err)).slice(0, 100)})`,
      );
      return {
        slug: target.slug,
        name: target.name,
        status: "ERR",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });

  const summary = {
    generatedAt: new Date().toISOString(),
    targetsAttempted: targets.length,
    dryRunSucceeded: okDry.length,
    liveAudited: liveResults.filter((r) => r.status === "OK").length,
    reposWithConfirmedFindings: liveResults.filter((r) => (r.confirmed ?? 0) > 0).length,
    totalConfirmedFindings: liveResults.reduce((s, r) => s + (r.confirmed ?? 0), 0),
    totalHighFindings: liveResults.reduce((s, r) => s + (r.high ?? 0), 0),
    totalCriticRejected: liveResults.reduce((s, r) => s + (r.rejected ?? 0), 0),
    totalTokens: liveResults.reduce((s, r) => s + (r.tokens ?? 0), 0),
    liveResults,
  };

  writeFileSync(path.join(OUT_DIR, "summary.json"), JSON.stringify(summary, null, 2), "utf8");
  console.log("\n=== Batch-100 Audit Complete ===");
  console.log(JSON.stringify({ ...summary, liveResults: undefined }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
