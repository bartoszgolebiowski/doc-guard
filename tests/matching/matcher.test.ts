import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildCandidatePairs,
  extractContractFacts,
  matchSymbolToContracts,
  scanDocContent,
  type DocIndex,
  type DocSymbol,
} from "../../src/core/index.js";

const SPEC_PATH = path.resolve("tests/fixtures/openapi/acme-v31.yaml");

function makeSymbol(partial: Partial<DocSymbol> & Pick<DocSymbol, "rawUrlOrPath">): DocSymbol {
  return {
    kind: partial.kind ?? "CURL",
    filePath: partial.filePath ?? "guide.md",
    startLine: partial.startLine ?? 10,
    endLine: partial.endLine ?? 10,
    method: partial.method,
    rawUrlOrPath: partial.rawUrlOrPath,
    rawSnippet: partial.rawSnippet ?? partial.rawUrlOrPath,
    inCodeBlock: partial.inCodeBlock ?? true,
  };
}

describe("PathMatcher & CandidatePair Builder (DISC-02)", () => {
  it("enforces literal-over-parameter specificity (/customers/search does NOT match /customers/{id})", async () => {
    const extraction = await extractContractFacts(SPEC_PATH);
    const matches = matchSymbolToContracts(
      makeSymbol({ method: "GET", rawUrlOrPath: "https://api.acme.com/v2/customers/search?q=ada" }),
      extraction,
    );

    expect(matches).toHaveLength(1);
    expect(matches[0]?.matchType).toBe("EXACT_METHOD_AND_PATH");
    expect(matches[0]?.contractFact?.operationKey).toBe("GET /customers/search");
  });

  it("matches concrete placeholders (/v2/customers/cus_123 and /customers/:id) to /customers/{id}", async () => {
    const extraction = await extractContractFacts(SPEC_PATH);

    const concreteMatches = matchSymbolToContracts(
      makeSymbol({ method: "GET", rawUrlOrPath: "/v2/customers/cus_123" }),
      extraction,
    );
    expect(concreteMatches).toHaveLength(1);
    expect(concreteMatches[0]?.contractFact?.operationKey).toBe("GET /customers/{id}");

    const colonMatches = matchSymbolToContracts(
      makeSymbol({ method: "DELETE", rawUrlOrPath: "/customers/:id" }),
      extraction,
    );
    expect(colonMatches).toHaveLength(1);
    expect(colonMatches[0]?.contractFact?.operationKey).toBe("DELETE /customers/{id}");
  });

  it("skips external third-party hosts while allowing generic placeholder hosts like example.com", async () => {
    const extraction = await extractContractFacts(SPEC_PATH);

    const githubMatches = matchSymbolToContracts(
      makeSymbol({ method: "GET", rawUrlOrPath: "https://api.github.com/v2/customers/cus_123" }),
      extraction,
    );
    expect(githubMatches).toHaveLength(0);

    const placeholderMatches = matchSymbolToContracts(
      makeSymbol({ method: "POST", rawUrlOrPath: "https://example.com/v2/customers" }),
      extraction,
    );
    expect(placeholderMatches).toHaveLength(1);
    expect(placeholderMatches[0]?.contractFact?.operationKey).toBe("POST /customers");
  });

  it("captures wrong HTTP method as priority-1 PATH_MATCH_METHOD_MISMATCH", async () => {
    const extraction = await extractContractFacts(SPEC_PATH);
    const matches = matchSymbolToContracts(
      makeSymbol({ method: "PUT", rawUrlOrPath: "https://api.acme.com/v2/customers" }),
      extraction,
    );

    expect(matches).toHaveLength(1);
    expect(matches[0]?.matchType).toBe("PATH_MATCH_METHOD_MISMATCH");
    expect(matches[0]?.relatedFacts?.map((f) => f.operationKey)).toEqual(["POST /customers"]);
  });

  it("captures removed/renamed endpoint on spec host as UNMATCHED_SPEC_ORIGIN_PATH with closest candidates", async () => {
    const extraction = await extractContractFacts(SPEC_PATH);
    const matches = matchSymbolToContracts(
      makeSymbol({ method: "POST", rawUrlOrPath: "https://api.acme.com/v2/charges" }),
      extraction,
    );

    expect(matches).toHaveLength(1);
    expect(matches[0]?.matchType).toBe("UNMATCHED_SPEC_ORIGIN_PATH");
    expect(matches[0]?.relatedFacts?.length).toBeGreaterThan(0);
    expect(matches[0]?.relatedFacts?.length).toBeLessThanOrEqual(5);
  });

  it("does NOT emit noisy UNMATCHED_SPEC_ORIGIN_PATH for bare root/docs links on spec host without HTTP method", async () => {
    const extraction = await extractContractFacts(SPEC_PATH);
    const rootLink = matchSymbolToContracts(
      makeSymbol({
        kind: "URL_REF",
        method: undefined,
        inCodeBlock: false,
        rawUrlOrPath: "https://api.acme.com/",
      }),
      extraction,
    );
    expect(rootLink).toHaveLength(0);

    const marketingLink = matchSymbolToContracts(
      makeSymbol({
        kind: "URL_REF",
        method: undefined,
        inCodeBlock: false,
        rawUrlOrPath: "https://api.acme.com/pricing",
      }),
      extraction,
    );
    expect(marketingLink).toHaveLength(0);

    // Stale v1 endpoint WITH curl/method DOES trigger UNMATCHED_SPEC_ORIGIN_PATH
    const staleVersion = matchSymbolToContracts(
      makeSymbol({
        kind: "CURL",
        method: "POST",
        rawUrlOrPath: "https://api.acme.com/v1/customers",
      }),
      extraction,
    );
    expect(staleVersion).toHaveLength(1);
    expect(staleVersion[0]?.matchType).toBe("UNMATCHED_SPEC_ORIGIN_PATH");
  });

  it("coalesces multiple hits for the same (filePath, operationKey) within 30 lines and anchors on curl with deterministic sort", async () => {
    const extraction = await extractContractFacts(SPEC_PATH);
    const docContent = [
      "# Customer Creation",
      "Use `POST /v2/customers` to create a customer.",
      "",
      "Example:",
      "```bash",
      "curl -X POST https://api.acme.com/v2/customers \\",
      '  -d \'{"email":"a@b.com","plan_tier":"starter"}\'',
      "```",
      "",
      "Again, `POST https://api.acme.com/v2/customers` returns 201.",
    ].join("\n");

    const fileIndex = scanDocContent("guide.md", "/abs/guide.md", docContent, false);
    const docIndex: DocIndex = {
      docsRoot: "/abs",
      filesScanned: 1,
      filesSkippedOversized: 0,
      files: [fileIndex],
      totalSymbols: fileIndex.symbols.length,
    };

    const run1 = buildCandidatePairs(extraction, docIndex);
    const run2 = buildCandidatePairs(extraction, docIndex);

    expect(run1).toHaveLength(1);
    expect(run1[0]?.matchedSymbol.kind).toBe("CURL");
    expect(run1[0]?.symbolStartLine).toBe(6);
    expect(run1[0]?.symbolEndLine).toBe(7);
    expect(run1[0]?.windowStartLine).toBe(1);
    expect(run1[0]?.windowEndLine).toBe(10);
    expect(run1[0]?.excerpt).toBe(docContent);
    expect(run1).toEqual(run2);
  });

  it("scales cleanly on 300 endpoints + 10,000-line llms-full.txt in < 1s", () => {
    const facts = Array.from({ length: 300 }, (_, i) => ({
      operationKey: `GET /v2/resources-${i}/{id}`,
      method: "GET" as const,
      pathTemplate: `/resources-${i}/{id}`,
      servers: [
        {
          rawUrl: "https://api.scale.dev/v2",
          host: "api.scale.dev",
          basePath: "/v2",
          isPlaceholderHost: false,
        },
      ],
      deprecated: false,
      auth: [],
      parameters: [],
      requestBodies: [],
      responses: [{ statusCode: "200", contentTypes: ["application/json"] }],
    }));

    const lines: string[] = ["# Huge llms-full.txt"];
    for (let i = 0; i < 200; i += 1) {
      lines.push(`## Resource ${i}`);
      lines.push("```bash");
      lines.push(`curl -X GET https://api.scale.dev/v2/resources-${i}/res_123`);
      lines.push("```");
      for (let p = 0; p < 46; p += 1) {
        lines.push(`Filler documentation line ${p} for resource ${i}.`);
      }
    }
    const bigContent = lines.join("\n");
    expect(lines.length).toBeGreaterThanOrEqual(10000);

    const start = performance.now();
    const fileIndex = scanDocContent("llms-full.txt", "/abs/llms-full.txt", bigContent, true);
    const pairs = buildCandidatePairs(
      {
        specVersion: "3.1.0",
        servers: [
          {
            rawUrl: "https://api.scale.dev/v2",
            host: "api.scale.dev",
            basePath: "/v2",
            isPlaceholderHost: false,
          },
        ],
        facts,
        warnings: [],
      },
      {
        docsRoot: "/abs",
        filesScanned: 1,
        filesSkippedOversized: 0,
        files: [fileIndex],
        totalSymbols: fileIndex.symbols.length,
      },
    );
    const elapsedMs = performance.now() - start;

    expect(pairs).toHaveLength(200);
    expect(elapsedMs).toBeLessThan(1000);
  });

  it("deterministically skips sibling API namespaces (e.g., /rest/webhooks/1.0/* when spec owns /rest/api/3/*) and includes sibling sub-paths on method mismatch", () => {
    const jiraStyleExtraction = {
      specVersion: "3.0.1",
      servers: [
        {
          rawUrl: "https://your-domain.atlassian.net",
          host: "your-domain.atlassian.net",
          basePath: "",
          isPlaceholderHost: true,
        },
      ],
      facts: [
        {
          operationKey: "GET /rest/api/3/webhook",
          method: "GET" as const,
          pathTemplate: "/rest/api/3/webhook",
          servers: [
            {
              rawUrl: "https://your-domain.atlassian.net",
              host: "your-domain.atlassian.net",
              basePath: "",
              isPlaceholderHost: true,
            },
          ],
          deprecated: false,
          auth: [],
          parameters: [],
          requestBodies: [],
          responses: [{ statusCode: "200", contentTypes: ["application/json"] }],
        },
        {
          operationKey: "PUT /rest/api/3/webhook/refresh",
          method: "PUT" as const,
          pathTemplate: "/rest/api/3/webhook/refresh",
          servers: [
            {
              rawUrl: "https://your-domain.atlassian.net",
              host: "your-domain.atlassian.net",
              basePath: "",
              isPlaceholderHost: true,
            },
          ],
          deprecated: false,
          auth: [],
          parameters: [],
          requestBodies: [],
          responses: [{ statusCode: "200", contentTypes: ["application/json"] }],
        },
      ],
      warnings: [],
    };

    // 1. Sibling namespace (/rest/webhooks/1.0/webhook) is skipped deterministically (0 matches)
    const siblingNamespace = matchSymbolToContracts(
      makeSymbol({
        kind: "CURL",
        method: "GET",
        rawUrlOrPath: "https://your-domain.atlassian.net/rest/webhooks/1.0/webhook",
      }),
      jiraStyleExtraction,
    );
    expect(siblingNamespace).toHaveLength(0);

    // 2. Method mismatch on /rest/api/3/webhook includes sibling PUT /rest/api/3/webhook/refresh
    const methodMismatch = matchSymbolToContracts(
      makeSymbol({
        kind: "CURL",
        method: "PUT",
        rawUrlOrPath: "https://your-domain.atlassian.net/rest/api/3/webhook",
      }),
      jiraStyleExtraction,
    );
    expect(methodMismatch).toHaveLength(1);
    expect(methodMismatch[0]?.matchType).toBe("PATH_MATCH_METHOD_MISMATCH");
    expect(methodMismatch[0]?.relatedFacts?.map((f) => f.operationKey)).toEqual([
      "GET /rest/api/3/webhook",
      "PUT /rest/api/3/webhook/refresh",
    ]);
  });
});
