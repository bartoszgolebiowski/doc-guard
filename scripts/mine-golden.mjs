#!/usr/bin/env node
/**
 * Mines all `reports/batch-100/<slug>/report.agent.json` files (plus top-level `reports/<slug>/report.agent.json`)
 * to surface the most diverse, high-signal real-world findings & Critic-rejected traps for the golden set.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const REPORT_DIRS = [path.resolve("reports/batch-100"), path.resolve("reports")];

const findings = [];
const rejected = [];
const seenRepos = new Set();

for (const baseDir of REPORT_DIRS) {
  if (!existsSync(baseDir)) continue;
  for (const entry of readdirSync(baseDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.endsWith("-dry-run") || entry.name === "batch-100") {
      continue;
    }
    const agentJson = path.join(baseDir, entry.name, "report.agent.json");
    if (!existsSync(agentJson) || seenRepos.has(entry.name)) continue;
    seenRepos.add(entry.name);

    try {
      const data = JSON.parse(readFileSync(agentJson, "utf8"));
      for (const f of data.findings ?? []) {
        findings.push({
          repo: entry.name,
          category: f.category,
          severity: f.severity,
          confidence: f.confidence,
          diffStatus: f.patch?.status,
          file: f.location?.relativePath,
          isLlmsTxt: f.isAgentReadinessDoc,
          citation: f.contractCitation,
          explanation: f.explanation,
          criticNotes: f.criticNotes,
          originalSnippet: f.patch?.originalSnippet,
          replacementSnippet: f.patch?.replacementSnippet,
          excerpt: f.excerpt?.slice(0, 500),
        });
      }
      for (const r of data.rejectedCandidates ?? []) {
        if (r.reason === "CRITIC_REJECTED" && r.critiqueNotes) {
          rejected.push({
            repo: entry.name,
            file: r.filePath,
            category: r.category,
            confidence: r.confidence,
            critiqueNotes: r.critiqueNotes,
          });
        }
      }
    } catch {
      // Skip malformed report
    }
  }
}

const byCategory = {};
for (const f of findings) {
  (byCategory[f.category] ??= []).push(f);
}

console.log(`Mined ${seenRepos.size} audited repos: ${findings.length} confirmed findings, ${rejected.length} Critic-rejected traps.\n`);
console.log("Findings by category:");
for (const [cat, list] of Object.entries(byCategory).sort((a, b) => b[1].length - a[1].length)) {
  console.log(`  ${cat}: ${list.length} (valid diff: ${list.filter((x) => x.diffStatus === "VALID").length})`);
}

const outPath = path.resolve("reports/batch-100/mined-candidates.json");
writeFileSync(
  outPath,
  JSON.stringify({ reposCount: seenRepos.size, findingsCount: findings.length, rejectedCount: rejected.length, byCategory, topRejected: rejected.slice(0, 60) }, null, 2),
  "utf8",
);
console.log(`\nSaved mined candidates to ${outPath}`);
