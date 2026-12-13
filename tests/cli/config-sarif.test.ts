import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { EXIT_CODE_CLEAN, EXIT_CODE_DRIFT_FOUND, runCli } from "../../src/cli/run-scan.js";
import type { LlmClient } from "../../src/core/index.js";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "docguard-cfg-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe("Phase 6: Multi-Spec docguard.config.json & SARIF 2.1.0 Reporter", () => {
  it("runs multiple targets from docguard.config.json with per-target report directories and emits valid SARIF 2.1.0", async () => {
    const dir = await makeTempDir();
    const specsDir = path.join(dir, "specs");
    const docsDir = path.join(dir, "docs");
    const reportsDir = path.join(dir, "out-reports");
    await mkdir(specsDir, { recursive: true });
    await mkdir(docsDir, { recursive: true });

    await writeFile(
      path.join(specsDir, "orders.yaml"),
      [
        "openapi: 3.1.0",
        "info: { title: Orders, version: 1.0.0 }",
        "servers: [{ url: https://api.acme.dev }]",
        "paths:",
        "  /v1/orders:",
        "    post:",
        "      description: Create order",
        "      responses: { '201': { description: Created } }",
      ].join("\n"),
      "utf8",
    );

    await writeFile(
      path.join(docsDir, "orders.md"),
      "```bash\ncurl -X PUT https://api.acme.dev/v1/orders\n```\n",
      "utf8",
    );

    const configPath = path.join(dir, "docguard.config.json");
    await writeFile(
      configPath,
      JSON.stringify(
        {
          targets: [
            { name: "orders-api", spec: "./specs/orders.yaml", docs: "./docs" },
            { name: "orders-prose", spec: "./specs/orders.yaml", checkSpecProse: true },
          ],
        },
        null,
        2,
      ),
      "utf8",
    );

    // 1. Multi-spec dry-run via --config
    let out = "";
    const dryCode = await runCli(
      ["scan", "--config", configPath, "--dry-run", "--report-dir", reportsDir],
      { stdout: (t) => (out += t), stderr: () => {}, env: {} },
    );
    expect(dryCode).toBe(EXIT_CODE_CLEAN);
    const ordersReport = await readFile(path.join(reportsDir, "orders-api", "report.md"), "utf8");
    const proseReport = await readFile(path.join(reportsDir, "orders-prose", "report.md"), "utf8");
    expect(ordersReport).toContain("orders.md");
    expect(proseReport).toContain("orders.yaml");

    // 2. SARIF 2.1.0 output on live drift finding
    const mockClient: LlmClient = {
      async verify() {
        return JSON.stringify({
          is_contradiction: true,
          category: "WRONG_METHOD",
          severity: "HIGH",
          confidence: 0.97,
          contract_citation: "POST /v1/orders",
          explanation: "Doc uses PUT instead of POST.",
          original_snippet: "curl -X PUT https://api.acme.dev/v1/orders",
          replacement_snippet: "curl -X POST https://api.acme.dev/v1/orders",
        });
      },
    };

    let sarifOut = "";
    const sarifCode = await runCli(
      [
        "scan",
        "--spec",
        path.join(specsDir, "orders.yaml"),
        "--docs",
        docsDir,
        "--single-pass",
        "--format",
        "sarif",
      ],
      { stdout: (t) => (sarifOut += t), stderr: () => {}, env: {}, llmClient: mockClient },
    );
    expect(sarifCode).toBe(EXIT_CODE_DRIFT_FOUND);

    const sarif = JSON.parse(sarifOut) as {
      version: string;
      runs: {
        tool: { driver: { name: string; rules: { id: string }[] } };
        results: { ruleId: string; level: string; locations: unknown[] }[];
      }[];
    };
    expect(sarif.version).toBe("2.1.0");
    expect(sarif.runs[0]?.tool.driver.name).toBe("DocGuard");
    expect(sarif.runs[0]?.results[0]?.ruleId).toBe("WRONG_METHOD");
    expect(sarif.runs[0]?.results[0]?.level).toBe("error");
  });
});
