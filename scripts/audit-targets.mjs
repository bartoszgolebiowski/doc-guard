#!/usr/bin/env node
/**
 * Batch-audit public GitHub API-first repositories with DocGuard.
 *
 * Defaults to --dry-run (0 AI calls) so you can safely test extraction,
 * doc discovery, and candidate-pair volume before spending BYOK tokens.
 *
 * Usage:
 *   node scripts/audit-targets.mjs                       # dry-run all 8 targets
 *   node scripts/audit-targets.mjs --only langfuse       # dry-run a single target
 *   node scripts/audit-targets.mjs --live --only resend --max-checks 20
 *   node scripts/audit-targets.mjs --refresh             # re-fetch specs & docs
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(".");
const CACHE_DIR = path.join(ROOT, ".audit-cache");
const REPORTS_DIR = path.join(ROOT, "reports");
const CLI_ENTRY = path.join(ROOT, "dist", "cli", "index.js");
const TARGETS_PATH = path.join(ROOT, "scripts", "targets.json");

if (!existsSync(CLI_ENTRY)) {
  console.error("Error: dist/cli/index.js not found. Run `npm run build` first.");
  process.exit(1);
}

const argv = process.argv.slice(2);
const liveMode = argv.includes("--live");
const refresh = argv.includes("--refresh");

const readFlag = (name) => {
  const idx = argv.indexOf(name);
  return idx >= 0 ? argv[idx + 1] : undefined;
};

const onlySlug = readFlag("--only");
const maxChecks = readFlag("--max-checks") ?? "25";
const customTargetsFile = readFlag("--targets");
const resolvedTargetsPath = customTargetsFile ? path.resolve(customTargetsFile) : TARGETS_PATH;

if (liveMode && !process.env.DOCGUARD_API_KEY) {
  console.error("Error: --live mode requires DOCGUARD_API_KEY in your environment.");
  process.exit(1);
}

const allTargets = JSON.parse(readFileSync(resolvedTargetsPath, "utf8"));
const targets = onlySlug
  ? allTargets.filter((t) => t.slug === onlySlug)
  : allTargets;

if (targets.length === 0) {
  console.error(`No target found for --only "${onlySlug}". Available: ${allTargets.map((t) => t.slug).join(", ")}`);
  process.exit(1);
}

mkdirSync(CACHE_DIR, { recursive: true });
mkdirSync(REPORTS_DIR, { recursive: true });

async function downloadText(url, destPath) {
  const res = await fetch(url, {
    headers: { "User-Agent": "DocGuard-Audit/1.0" },
    redirect: "follow",
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  const text = await res.text();
  mkdirSync(path.dirname(destPath), { recursive: true });
  writeFileSync(destPath, text, "utf8");
}

function ensureDocsRepo(repoUrl, subdir, destDir) {
  if (refresh && existsSync(destDir)) {
    rmSync(destDir, { recursive: true, force: true });
  }
  if (existsSync(destDir)) {
    return;
  }

  mkdirSync(path.dirname(destDir), { recursive: true });
  const gitOpts = { stdio: "pipe", timeout: 60_000 };
  if (subdir && subdir !== ".") {
    // Sparse shallow clone: fetches only the docs folder, saving gigabytes on monorepos
    execFileSync(
      "git",
      ["-c", "core.longpaths=true", "clone", "--depth", "1", "--filter=blob:none", "--sparse", repoUrl, destDir],
      gitOpts,
    );
    execFileSync(
      "git",
      ["-c", "core.longpaths=true", "-C", destDir, "sparse-checkout", "set", subdir],
      gitOpts,
    );
  } else {
    execFileSync("git", ["-c", "core.longpaths=true", "clone", "--depth", "1", repoUrl, destDir], gitOpts);
  }
}

function extractMetric(reportText, label) {
  const regex = new RegExp(`\\|\\s*${label}\\s*\\|\\s*([^|]+)\\|`);
  const m = regex.exec(reportText);
  return m ? m[1].trim() : "-";
}

console.log(
  `Running DocGuard batch audit (${liveMode ? `LIVE, --max-checks=${maxChecks}` : "DRY RUN (0 AI calls)"}) on ${targets.length} target(s)...\n`,
);

const results = [];

for (const target of targets) {
  const targetCache = path.join(CACHE_DIR, target.slug);
  const specDest = path.join(targetCache, target.specFilename || "openapi.yaml");
  const targetReportDir = path.join(REPORTS_DIR, `${target.slug}${liveMode ? "" : "-dry-run"}`);
  const reportFile = path.join(targetReportDir, "report.md");

  process.stdout.write(`==> [${target.slug}] ${target.name} ... `);

  try {
    // 1. Fetch OpenAPI spec
    if (refresh || !existsSync(specDest)) {
      await downloadText(target.specUrl, specDest);
    }

    // 2. Fetch docs (either sparse git clone or public llms-full.txt)
    let docsDir;
    if (target.docsRepo) {
      const repoDir = path.join(targetCache, "docs-repo");
      ensureDocsRepo(target.docsRepo, target.docsSubdir, repoDir);
      docsDir =
        target.docsSubdir && target.docsSubdir !== "."
          ? path.join(repoDir, target.docsSubdir)
          : repoDir;
    } else if (target.llmsTxtUrl) {
      docsDir = path.join(targetCache, "llms-docs");
      const llmsPath = path.join(docsDir, "llms-full.txt");
      if (refresh || !existsSync(llmsPath)) {
        await downloadText(target.llmsTxtUrl, llmsPath);
      }
    } else {
      throw new Error("Target must define either docsRepo or llmsTxtUrl.");
    }

    // 3. Run built DocGuard CLI (emits report.md, report.html, report.agent.json)
    const cliArgs = [
      CLI_ENTRY,
      "scan",
      "--spec",
      specDest,
      "--docs",
      docsDir,
      "--report-dir",
      targetReportDir,
    ];
    for (const pattern of target.exclude || []) {
      cliArgs.push("--exclude", pattern);
    }
    if (liveMode) {
      cliArgs.push("--max-checks", String(maxChecks));
      cliArgs.push("--cache", path.join(targetCache, "checkpoint.json"));
    } else {
      cliArgs.push("--dry-run");
    }

    let exitCode = 0;
    try {
      execFileSync(process.execPath, cliArgs, { stdio: "pipe" });
    } catch (err) {
      exitCode = err.status ?? 1;
      if (exitCode !== 2) {
        const stderr = err.stderr ? err.stderr.toString("utf8").trim() : err.message;
        throw new Error(`CLI exited ${exitCode}: ${stderr}`);
      }
    }

    const reportText = readFileSync(reportFile, "utf8");
    const filesScanned = extractMetric(reportText, "Files Scanned");
    const facts = extractMetric(reportText, "Contract Facts Extracted");
    const pairs = extractMetric(reportText, "Candidate Pairs Found");
    const findings = liveMode ? extractMetric(reportText, "Confirmed Findings") : "0 (dry-run)";

    console.log(`OK (exit=${exitCode}, files=${filesScanned}, facts=${facts}, pairs=${pairs})`);
    results.push({
      slug: target.slug,
      status: exitCode === 2 ? "DRIFT" : "OK",
      filesScanned,
      facts,
      pairs,
      findings,
      report: path.relative(ROOT, reportFile),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.log(`FAILED (${msg})`);
    results.push({
      slug: target.slug,
      status: "ERROR",
      filesScanned: "-",
      facts: "-",
      pairs: "-",
      findings: msg.slice(0, 60),
      report: "-",
    });
  }
}

console.log("\n=== Batch Audit Summary ===");
console.table(results);
