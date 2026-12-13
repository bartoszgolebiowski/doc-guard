#!/usr/bin/env node
/**
 * Optional live LLM evaluation script against the human-labeled golden validation suite.
 * Requires DOCGUARD_API_KEY (and optional DOCGUARD_BASE_URL, DOCGUARD_MODEL).
 * Run after `npm run build`:
 *   DOCGUARD_API_KEY=sk-... node scripts/eval-golden.mjs
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  DriftVerifier,
  OpenAiCompatibleLlmClient,
  buildCandidatePairs,
  extractContractFacts,
  scanDocContent,
} from "../dist/core/index.js";

const apiKey = process.env.DOCGUARD_API_KEY;
if (!apiKey) {
  console.error("Error: DOCGUARD_API_KEY is required to run live golden evaluation.");
  process.exit(1);
}

const goldenDir = path.resolve("tests/fixtures/golden");
const specPath = path.join(goldenDir, "openapi.yaml");
const cases = JSON.parse(readFileSync(path.join(goldenDir, "cases.json"), "utf8"));

const client = new OpenAiCompatibleLlmClient({
  apiKey,
  baseUrl: process.env.DOCGUARD_BASE_URL,
  model: process.env.DOCGUARD_MODEL,
});

const extraction = await extractContractFacts(specPath);

let tp = 0;
let fp = 0;
let fn = 0;
let tn = 0;

for (const tc of cases) {
  const isLlmsTxt = path.basename(tc.docFile).toLowerCase() === "llms.txt";
  const fileIndex = scanDocContent(tc.docFile, `/virtual/${tc.docFile}`, tc.docContent, isLlmsTxt);
  const pairs = buildCandidatePairs(extraction, {
    docsRoot: "/virtual",
    filesScanned: 1,
    filesSkippedOversized: 0,
    files: [fileIndex],
    totalSymbols: fileIndex.symbols.length,
  });

  if (pairs.length === 0) {
    if (tc.label === "NON_CONTRADICTION") {
      tn += 1;
      console.log(`[PASS] ${tc.id} (0 pairs deterministically)`);
    } else {
      fn += 1;
      console.log(`[MISS] ${tc.id} (0 pairs extracted)`);
    }
    continue;
  }

  const verifier = new DriftVerifier(client, {
    fileContentResolver: async () => tc.docContent,
  });
  const summary = await verifier.verifyPairs(pairs);
  const flagged = summary.confirmedFindings > 0;

  if (tc.label === "TRUE_CONTRADICTION") {
    if (flagged) {
      tp += 1;
      console.log(`[PASS] ${tc.id} -> ${summary.findings[0].category} (${summary.findings[0].confidence})`);
    } else {
      fn += 1;
      console.log(`[MISS] ${tc.id} (not flagged)`);
    }
  } else {
    if (flagged) {
      fp += 1;
      console.log(`[FP  ] ${tc.id} -> ${summary.findings[0].category} (${summary.findings[0].confidence})`);
    } else {
      tn += 1;
      console.log(`[PASS] ${tc.id} (correctly ignored)`);
    }
  }
}

const totalEmitted = tp + fp;
const fpr = totalEmitted === 0 ? 0 : fp / totalEmitted;
const precision = totalEmitted === 0 ? 1 : tp / totalEmitted;
const recall = tp + fn === 0 ? 1 : tp / (tp + fn);

console.log("\n=== Live Golden Suite Summary ===");
console.log(`TP=${tp} FP=${fp} TN=${tn} FN=${fn}`);
console.log(`Precision: ${(precision * 100).toFixed(1)}% | Recall: ${(recall * 100).toFixed(1)}% | FPR: ${(fpr * 100).toFixed(1)}%`);

if (fpr >= 0.05) {
  console.error("FAIL: False Positive Rate >= 5%");
  process.exit(2);
}
