import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildCandidatePairs,
  buildDocIndex,
  extractContractFacts,
} from "../../src/core/index.js";

const SPEC_PATH = path.resolve("tests/fixtures/openapi/acme-v31.yaml");
const DOCS_DIR = path.resolve("tests/fixtures/docs");

describe("Phase 1 End-to-End Pipeline", () => {
  it("runs ContractExtractor + DocIndexer + CandidatePair builder cleanly with --exclude and llms.txt tagging", async () => {
    const extraction = await extractContractFacts(SPEC_PATH);
    const docIndex = await buildDocIndex(DOCS_DIR, { exclude: ["v1/**"] });
    const pairs = buildCandidatePairs(extraction, docIndex);

    // Excluded files produce 0 pairs
    expect(pairs.some((p) => p.filePath.includes("changelog"))).toBe(false);
    expect(pairs.some((p) => p.filePath.includes("v1/legacy.md"))).toBe(false);

    // guides/customers.mdx pairs: POST /customers, GET /customers/{id}, DELETE /customers/{id}
    const mdxPairs = pairs.filter((p) => p.filePath === "guides/customers.mdx");
    expect(mdxPairs.map((p) => p.contractFact?.operationKey).sort()).toEqual([
      "DELETE /customers/{id}",
      "GET /customers/{id}",
      "POST /customers",
    ]);

    // llms.txt pairs are tagged with isLlmsTxt: true
    const llmsPairs = pairs.filter((p) => p.filePath === "llms.txt");
    expect(llmsPairs.length).toBeGreaterThanOrEqual(2);
    expect(llmsPairs.every((p) => p.isLlmsTxt)).toBe(true);
    expect(llmsPairs.map((p) => p.contractFact?.operationKey).sort()).toEqual([
      "GET /legacy/invoices",
      "POST /customers",
    ]);

    // Deprecated operation pair is captured cleanly
    const legacyPair = llmsPairs.find(
      (p) => p.contractFact?.operationKey === "GET /legacy/invoices",
    );
    expect(legacyPair?.contractFact?.deprecated).toBe(true);
    expect(legacyPair?.priority).toBe(3);

    // Excerpts are raw unnumbered text for VERF-04 verbatim matching
    expect(mdxPairs[0]?.excerpt).not.toMatch(/^\d+:\s/);
  });
});
