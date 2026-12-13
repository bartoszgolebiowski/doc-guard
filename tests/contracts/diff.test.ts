import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseCliArgs } from "../../src/cli/args.js";
import { PR_COMMENT_MARKER } from "../../src/cli/reporters/pr-comment-reporter.js";
import { EXIT_CODE_CLEAN, EXIT_CODE_DRIFT_FOUND, runCli } from "../../src/cli/run-scan.js";
import {
  diffContractFacts,
  filterCandidatePairsByDiff,
  type CandidatePair,
  type ContractFact,
  type ExtractionResult,
  type LlmClient,
} from "../../src/core/index.js";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "docguard-diff-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

function makeFact(overrides: Partial<ContractFact>): ContractFact {
  return {
    operationKey: "POST /v1/orders",
    method: "POST",
    pathTemplate: "/v1/orders",
    servers: [{ rawUrl: "https://api.acme.dev", basePath: "", isPlaceholderHost: false }],
    deprecated: false,
    auth: [],
    parameters: [],
    requestBodies: [],
    responses: [{ statusCode: "200", contentTypes: ["application/json"] }],
    ...overrides,
  };
}

function makeExtraction(facts: readonly ContractFact[]): ExtractionResult {
  return {
    specVersion: "3.1.0",
    servers: [{ rawUrl: "https://api.acme.dev", basePath: "", isPlaceholderHost: false }],
    facts,
    warnings: [],
  };
}

describe("Phase 4 ACTN-01: Deterministic OpenAPI Contract Diffing", () => {
  it("returns zero changes when contracts are identical (0 AI calls No-Op)", () => {
    const fact = makeFact({});
    const diff = diffContractFacts(makeExtraction([fact]), makeExtraction([fact]));

    expect(diff.hasContractChanges).toBe(false);
    expect(diff.changes).toHaveLength(0);
    expect(diff.changedOperationKeys).toEqual([]);
  });

  it("classifies ENDPOINT_REMOVED, ENDPOINT_ADDED, PARAM_CHANGED, SCHEMA_FIELD_MODIFIED, RESPONSE_CODE_CHANGED, AUTH_CHANGED, and DEPRECATED", () => {
    const base = makeExtraction([
      makeFact({
        operationKey: "DELETE /v1/legacy/{id}",
        method: "DELETE",
        pathTemplate: "/v1/legacy/{id}",
      }),
      makeFact({
        operationKey: "POST /v1/orders",
        parameters: [{ name: "region", in: "query", required: false, deprecated: false }],
        requestBodies: [
          {
            contentType: "application/json",
            required: true,
            schema: {
              types: ["object"],
              nullable: false,
              required: ["amount"],
              properties: {
                amount: { types: ["integer"], nullable: false },
              },
            },
          },
        ],
        responses: [{ statusCode: "200", contentTypes: ["application/json"] }],
      }),
    ]);

    const head = makeExtraction([
      makeFact({
        operationKey: "POST /v1/orders",
        deprecated: true,
        auth: [[{ schemeName: "bearer", type: "http", httpScheme: "bearer" }]],
        parameters: [{ name: "region", in: "query", required: true, deprecated: false }],
        requestBodies: [
          {
            contentType: "application/json",
            required: true,
            schema: {
              types: ["object"],
              nullable: false,
              required: ["amount", "currency"],
              properties: {
                amount: { types: ["integer"], nullable: false },
                currency: { types: ["string"], nullable: false },
              },
            },
          },
        ],
        responses: [{ statusCode: "201", contentTypes: ["application/json"] }],
      }),
      makeFact({
        operationKey: "GET /v1/health",
        method: "GET",
        pathTemplate: "/v1/health",
      }),
    ]);

    const diff = diffContractFacts(base, head);
    expect(diff.hasContractChanges).toBe(true);
    expect(diff.removedOperationKeys).toEqual(["DELETE /v1/legacy/{id}"]);
    expect(diff.addedOperationKeys).toEqual(["GET /v1/health"]);

    const kinds = new Set(diff.changes.map((c) => c.kind));
    expect(kinds).toEqual(
      new Set([
        "ENDPOINT_REMOVED",
        "ENDPOINT_ADDED",
        "DEPRECATED",
        "AUTH_CHANGED",
        "PARAM_CHANGED",
        "SCHEMA_FIELD_MODIFIED",
        "RESPONSE_CODE_CHANGED",
      ]),
    );
    expect(diff.breakingCount).toBeGreaterThanOrEqual(5);
  });

  it("filters CandidatePairs strictly to changed operations AND matches UNMATCHED_SPEC_ORIGIN_PATH for removed endpoints", () => {
    const base = makeExtraction([
      makeFact({
        operationKey: "DELETE /v1/legacy/{id}",
        method: "DELETE",
        pathTemplate: "/v1/legacy/{id}",
      }),
      makeFact({ operationKey: "GET /v1/unchanged", method: "GET", pathTemplate: "/v1/unchanged" }),
    ]);
    const head = makeExtraction([
      makeFact({ operationKey: "GET /v1/unchanged", method: "GET", pathTemplate: "/v1/unchanged" }),
    ]);
    const diff = diffContractFacts(base, head);

    const unchangedPair: CandidatePair = {
      id: "p-unchanged",
      matchType: "EXACT_METHOD_AND_PATH",
      priority: 1,
      filePath: "docs/a.md",
      absolutePath: "/tmp/a.md",
      isLlmsTxt: false,
      symbolStartLine: 1,
      symbolEndLine: 1,
      windowStartLine: 1,
      windowEndLine: 1,
      excerpt: "GET /v1/unchanged",
      matchedSymbol: {
        kind: "INLINE_REF",
        filePath: "docs/a.md",
        startLine: 1,
        endLine: 1,
        method: "GET",
        rawUrlOrPath: "/v1/unchanged",
        rawSnippet: "GET /v1/unchanged",
        inCodeBlock: false,
      },
      contractFact: head.facts[0],
    };

    const removedPair: CandidatePair = {
      id: "p-removed",
      matchType: "UNMATCHED_SPEC_ORIGIN_PATH",
      priority: 1,
      filePath: "docs/b.md",
      absolutePath: "/tmp/b.md",
      isLlmsTxt: false,
      symbolStartLine: 5,
      symbolEndLine: 5,
      windowStartLine: 1,
      windowEndLine: 10,
      excerpt: "curl -X DELETE https://api.acme.dev/v1/legacy/ord_123",
      matchedSymbol: {
        kind: "CURL",
        filePath: "docs/b.md",
        startLine: 5,
        endLine: 5,
        method: "DELETE",
        rawUrlOrPath: "https://api.acme.dev/v1/legacy/ord_123",
        rawSnippet: "curl -X DELETE https://api.acme.dev/v1/legacy/ord_123",
        inCodeBlock: true,
      },
    };

    const scoped = filterCandidatePairsByDiff([unchangedPair, removedPair], diff);
    expect(scoped.map((p) => p.id)).toEqual(["p-removed"]);
  });
});

describe("Phase 4 ACTN-02: CLI Diff Mode, PR Comment Reporter & Zero-Code ROI Summary", () => {
  it("short-circuits with exit 0 and 0 AI calls on No-Op diff even without DOCGUARD_API_KEY, and writes zero-code ROI summary", async () => {
    const dir = await makeTempDir();
    const specYaml = [
      "openapi: 3.1.0",
      "info: { title: Demo, version: 1.0.0 }",
      "servers: [{ url: https://api.acme.dev }]",
      "paths:",
      "  /v1/orders:",
      "    post:",
      "      description: Original prose",
      "      responses: { '200': { description: ok } }",
    ].join("\n");
    const headSpecYaml = specYaml.replace("Original prose", "Updated prose only");

    const basePath = path.join(dir, "base.yaml");
    const headPath = path.join(dir, "head.yaml");
    const docsDir = path.join(dir, "docs");
    const summaryPath = path.join(dir, "roi.json");
    await writeFile(basePath, specYaml, "utf8");
    await writeFile(headPath, headSpecYaml, "utf8");

    let out = "";
    const code = await runCli(
      [
        "scan",
        "--base-spec",
        basePath,
        "--spec",
        headPath,
        "--docs",
        docsDir,
        "--format",
        "pr-comment",
        "--summary-json",
        summaryPath,
      ],
      { stdout: (t) => (out += t), stderr: () => {}, env: {} },
    );

    expect(code).toBe(EXIT_CODE_CLEAN);
    expect(out).toContain(PR_COMMENT_MARKER);
    expect(out).toContain("No Contract Changes");

    const roi = JSON.parse(await readFile(summaryPath, "utf8")) as Record<string, unknown>;
    expect(roi["zeroCodeRetention"]).toBe(true);
    expect(roi["mode"]).toBe("no-op");
  });

  it("renders idempotent pr-comment with diff & 1-click Cursor prompt when drift is confirmed on a changed endpoint", async () => {
    const dir = await makeTempDir();
    const basePath = path.join(dir, "base.yaml");
    const headPath = path.join(dir, "head.yaml");
    const docsDir = path.join(dir, "docs");
    await writeFile(
      basePath,
      [
        "openapi: 3.1.0",
        "info: { title: Demo, version: 1.0.0 }",
        "servers: [{ url: https://api.acme.dev }]",
        "paths:",
        "  /v1/orders:",
        "    put:",
        "      responses: { '200': { description: ok } }",
      ].join("\n"),
      "utf8",
    );
    await writeFile(
      headPath,
      [
        "openapi: 3.1.0",
        "info: { title: Demo, version: 1.0.0 }",
        "servers: [{ url: https://api.acme.dev }]",
        "paths:",
        "  /v1/orders:",
        "    post:",
        "      responses: { '200': { description: ok } }",
      ].join("\n"),
      "utf8",
    );
    await import("node:fs/promises").then((fs) => fs.mkdir(docsDir, { recursive: true }));
    await writeFile(
      path.join(docsDir, "guide.md"),
      "```bash\ncurl -X PUT https://api.acme.dev/v1/orders\n```\n",
      "utf8",
    );

    const mockClient: LlmClient = {
      async verify() {
        return JSON.stringify({
          is_contradiction: true,
          category: "WRONG_METHOD",
          severity: "HIGH",
          confidence: 0.96,
          contract_citation: "POST /v1/orders",
          explanation: "PUT was replaced by POST.",
          original_snippet: "curl -X PUT https://api.acme.dev/v1/orders",
          replacement_snippet: "curl -X POST https://api.acme.dev/v1/orders",
        });
      },
    };

    let out = "";
    const code = await runCli(
      [
        "scan",
        "--base-spec",
        basePath,
        "--spec",
        headPath,
        "--docs",
        docsDir,
        "--single-pass",
        "--format",
        "pr-comment",
      ],
      { stdout: (t) => (out += t), stderr: () => {}, env: {}, llmClient: mockClient },
    );

    expect(code).toBe(EXIT_CODE_DRIFT_FOUND);
    expect(out).toContain(PR_COMMENT_MARKER);
    expect(out).toContain("Copy 1-Click Fix Prompt for Cursor / Claude Code");
    expect(out).toContain("-curl -X PUT https://api.acme.dev/v1/orders");
    expect(out).toContain("+curl -X POST https://api.acme.dev/v1/orders");

    const parsed = parseCliArgs([
      "scan",
      "--spec",
      headPath,
      "--base-spec",
      basePath,
      "--docs",
      docsDir,
      "--max-changed-ops",
      "10",
    ]);
    expect(parsed.command).toBe("scan");
    if (parsed.command === "scan") {
      expect(parsed.maxChangedOps).toBe(10);
      expect(parsed.baseSpecPath).toBe(basePath);
    }
  });
});
