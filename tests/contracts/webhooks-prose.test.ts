import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { EXIT_CODE_CLEAN, runCli } from "../../src/cli/run-scan.js";
import { buildSpecProseCandidatePairs, extractContractFacts } from "../../src/core/index.js";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "docguard-webhooks-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe("Phase 5: OpenAPI 3.1 webhooks & --check-spec-prose self-contradiction", () => {
  it("extracts OpenAPI 3.1 webhooks into ContractFacts and builds internal prose/example CandidatePairs", async () => {
    const dir = await makeTempDir();
    const specPath = path.join(dir, "api.yaml");
    await writeFile(
      specPath,
      [
        "openapi: 3.1.0",
        "info: { title: Billing, version: 1.0.0 }",
        "paths:",
        "  /v1/invoices:",
        "    post:",
        "      summary: Create an invoice",
        "      description: Status must be 'active' or 'paused'.",
        "      requestBody:",
        "        required: true",
        "        content:",
        "          application/json:",
        "            example: { status: 'active' }",
        "            schema:",
        "              type: object",
        "              properties:",
        "                status:",
        "                  type: string",
        "                  enum: [ENABLED, DISABLED]",
        "      responses: { '201': { description: Created } }",
        "webhooks:",
        "  invoice.paid:",
        "    post:",
        "      description: Fires when an invoice is paid.",
        "      requestBody:",
        "        required: true",
        "        content:",
        "          application/json:",
        "            schema:",
        "              type: object",
        "              required: [invoiceId]",
        "              properties:",
        "                invoiceId: { type: string }",
        "      responses: { '200': { description: Ack } }",
      ].join("\n"),
      "utf8",
    );

    const extraction = await extractContractFacts(specPath);
    expect(extraction.facts.map((f) => f.operationKey)).toEqual([
      "POST /v1/invoices",
      "WEBHOOK POST invoice.paid",
    ]);
    const webhookFact = extraction.facts.find((f) => f.isWebhook);
    expect(webhookFact?.requestBodies[0]?.schema?.required).toEqual(["invoiceId"]);

    const prosePairs = await buildSpecProseCandidatePairs(specPath, extraction);
    expect(prosePairs).toHaveLength(2);
    expect(prosePairs[0]?.excerpt).toContain("Status must be 'active' or 'paused'.");
    expect(prosePairs[0]?.excerpt).toContain('Example (application/json): {"status":"active"}');

    // Works via CLI --dry-run with ZERO --docs directory!
    let out = "";
    const code = await runCli(["scan", "--spec", specPath, "--check-spec-prose", "--dry-run"], {
      stdout: (t) => (out += t),
      stderr: () => {},
      env: {},
    });
    expect(code).toBe(EXIT_CODE_CLEAN);
    expect(out).toContain("POST /v1/invoices");
    expect(out).toContain("WEBHOOK POST invoice.paid");
  });
});
