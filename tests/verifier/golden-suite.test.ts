import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CONTRADICTION_CATEGORIES,
  DriftVerifier,
  buildCandidatePairs,
  extractContractFacts,
  scanDocContent,
  type ContradictionCategory,
  type DocIndex,
  type LlmClient,
  type RawVerdict,
} from "../../src/core/index.js";

interface GoldenCase {
  readonly id: string;
  readonly label: "TRUE_CONTRADICTION" | "NON_CONTRADICTION";
  readonly expectedCategory: ContradictionCategory | null;
  readonly allowlistTrap?: string;
  readonly expectDiffFallback?: boolean;
  readonly docFile: string;
  readonly docContent: string;
  readonly replayVerdict: RawVerdict | null;
}

const GOLDEN_DIR = path.resolve("tests/fixtures/golden");
const GOLDEN_SPEC = path.join(GOLDEN_DIR, "openapi.yaml");
const GOLDEN_CASES: GoldenCase[] = JSON.parse(
  readFileSync(path.join(GOLDEN_DIR, "cases.json"), "utf8"),
);

describe("Golden Validation Suite (VERF-01..04, < 5% FPR)", () => {
  it("covers every contradiction category and achieves < 5% FPR (>= 95% precision) deterministically offline", async () => {
    const extraction = await extractContractFacts(GOLDEN_SPEC);

    // Ensure golden fixture covers all 9 contradiction categories
    const coveredCategories = new Set(
      GOLDEN_CASES.filter((c) => c.expectedCategory !== null).map((c) => c.expectedCategory!),
    );
    for (const cat of CONTRADICTION_CATEGORIES) {
      expect(coveredCategories.has(cat)).toBe(true);
    }

    let truePositives = 0;
    let falsePositives = 0;
    let falseNegatives = 0;
    let totalEmitted = 0;

    for (const testCase of GOLDEN_CASES) {
      const isLlmsTxt = path.basename(testCase.docFile).toLowerCase() === "llms.txt";
      const fileIndex = scanDocContent(
        testCase.docFile,
        `/virtual/${testCase.docFile}`,
        testCase.docContent,
        isLlmsTxt,
      );
      const docIndex: DocIndex = {
        docsRoot: "/virtual",
        filesScanned: 1,
        filesSkippedOversized: 0,
        files: [fileIndex],
        totalSymbols: fileIndex.symbols.length,
      };

      const pairs = buildCandidatePairs(extraction, docIndex);

      if (testCase.replayVerdict === null) {
        // External URL trap: must produce 0 candidate pairs deterministically before any LLM call
        expect(pairs).toHaveLength(0);
        continue;
      }

      expect(pairs.length).toBeGreaterThanOrEqual(1);

      const replayClient: LlmClient = {
        async verify() {
          return JSON.stringify(testCase.replayVerdict);
        },
      };

      const verifier = new DriftVerifier(replayClient, {
        fileContentResolver: async () => testCase.docContent,
      });

      const summary = await verifier.verifyPairs(pairs);
      const emittedCount = summary.findings.length;
      totalEmitted += emittedCount;

      if (testCase.label === "TRUE_CONTRADICTION") {
        if (emittedCount > 0) {
          truePositives += 1;
          expect(summary.findings[0]?.category).toBe(testCase.expectedCategory);
          if (testCase.expectDiffFallback) {
            expect(summary.findings[0]?.diffStatus).toBe("FALLBACK_EXPLANATION_ONLY");
            expect(summary.findings[0]?.originalSnippet).toBeUndefined();
          } else {
            expect(summary.findings[0]?.diffStatus).toBe("VALID");
          }
        } else {
          falseNegatives += 1;
        }
      } else {
        if (emittedCount > 0) {
          falsePositives += emittedCount;
        }
      }
    }

    const fpr = totalEmitted === 0 ? 0 : falsePositives / totalEmitted;
    const precision = totalEmitted === 0 ? 1 : truePositives / totalEmitted;

    expect(falseNegatives).toBe(0);
    expect(falsePositives).toBe(0);
    expect(fpr).toBeLessThan(0.05);
    expect(precision).toBeGreaterThanOrEqual(0.95);
  });
});
