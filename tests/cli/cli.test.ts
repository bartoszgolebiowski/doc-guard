import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  EXIT_CODE_CLEAN,
  EXIT_CODE_DRIFT_FOUND,
  EXIT_CODE_ERROR,
  runCli,
} from "../../src/cli/run-scan.js";
import type { LlmClient } from "../../src/core/index.js";

const SPEC_PATH = path.resolve("tests/fixtures/openapi/acme-v31.yaml");
const SWAGGER_V2_PATH = path.resolve("tests/fixtures/openapi/swagger-v2.json");
const DOCS_DIR = path.resolve("tests/fixtures/docs");

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...collectTsFiles(full));
    } else if (full.endsWith(".ts")) {
      out.push(full);
    }
  }
  return out;
}

describe("DocGuard CLI & Reporting (REPT-01 & REPT-02)", () => {
  it("runs --dry-run with 0 AI calls, exits 0, and outputs summary + llms.txt Agent-Readiness preview", async () => {
    let out = "";
    let err = "";
    let llmCalled = false;

    const spyClient: LlmClient = {
      async verify() {
        llmCalled = true;
        return "{}";
      },
    };

    const code = await runCli(
      ["scan", "--spec", SPEC_PATH, "--docs", DOCS_DIR, "--exclude", "v1/**", "--dry-run"],
      {
        stdout: (t) => {
          out += t;
        },
        stderr: (t) => {
          err += t;
        },
        llmClient: spyClient,
      },
    );

    expect(code).toBe(EXIT_CODE_CLEAN);
    expect(err).toBe("");
    expect(llmCalled).toBe(false);
    expect(out).toContain("# DocGuard Drift Audit Report");
    expect(out).toContain("Dry Run (0 AI calls)");
    expect(out).toContain("`llms.txt` `[Agent-Readiness]`");
    expect(out).toContain("`guides/customers.mdx`");
    expect(out).not.toContain("v1/legacy.md");
  });

  it("exits 2 when drift is found and outputs 60s verifiable Markdown report with --max-checks and --output", async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "docguard-cli-out-"));
    const outFile = path.join(tmpDir, "reports", "drift.md");
    try {
      let stdout = "";
      let stderr = "";
      let calls = 0;

      const mockClient: LlmClient = {
        async verify(prompt) {
          calls += 1;
          if (
            prompt.userPrompt.includes("llms.txt") &&
            prompt.userPrompt.includes("legacy/invoices")
          ) {
            return JSON.stringify({
              is_contradiction: true,
              category: "UNDOCUMENTED_DEPRECATION",
              severity: "MEDIUM",
              confidence: 0.93,
              contract_citation: "GET /legacy/invoices (deprecated: true)",
              explanation:
                "The endpoint GET /legacy/invoices is deprecated in OpenAPI 3.1. Update llms.txt to mark it deprecated.",
              original_snippet: "Endpoint: GET https://api.acme.com/v2/legacy/invoices",
              replacement_snippet:
                "Endpoint: GET https://api.acme.com/v2/legacy/invoices (Deprecated)",
            });
          }
          if (prompt.userPrompt.includes("guides/customers.mdx")) {
            return JSON.stringify({
              is_contradiction: true,
              category: "WRONG_METHOD",
              severity: "HIGH",
              confidence: 0.96,
              contract_citation: "POST /customers",
              explanation: "Simulated HIGH finding for CLI report ordering.",
              original_snippet: "curl https://api.acme.com/v2/customers \\",
              replacement_snippet: "curl -X POST https://api.acme.com/v2/customers \\",
            });
          }
          return JSON.stringify({
            is_contradiction: false,
            category: null,
            severity: null,
            confidence: 0.95,
            contract_citation: "",
            explanation: "No contradiction.",
            original_snippet: null,
            replacement_snippet: null,
          });
        },
      };

      const code = await runCli(
        [
          "scan",
          "--spec",
          SPEC_PATH,
          "--docs",
          DOCS_DIR,
          "--exclude",
          "v1/**",
          "--single-pass",
          "--max-checks",
          "4",
          "--output",
          outFile,
        ],
        {
          stdout: (t) => {
            stdout += t;
          },
          stderr: (t) => {
            stderr += t;
          },
          llmClient: mockClient,
        },
      );

      expect(code).toBe(EXIT_CODE_DRIFT_FOUND);
      expect(stderr).toBe("");
      expect(calls).toBe(4);
      expect(stdout).toContain("DocGuard audit report (markdown) written to");

      const report = readFileSync(outFile, "utf8");
      expect(report).toContain("## Scan Summary");
      expect(report).toContain("| Candidate Pairs Checked | 4 |");
      expect(report).toContain("## Confirmed Contradictions");
      expect(report).toContain("[HIGH] `WRONG_METHOD`");
      expect(report).toContain("**OpenAPI Contract Citation:** `POST /customers`");
      expect(report).toContain("**Minimal Diff Preview:**");
      expect(report).toContain("Before:");
      expect(report).toContain("After:");
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("exits 0 when semantic verification finds zero contradictions", async () => {
    const cleanClient: LlmClient = {
      async verify() {
        return JSON.stringify({
          is_contradiction: false,
          category: null,
          severity: null,
          confidence: 0.98,
          contract_citation: "",
          explanation: "Consistent with OpenAPI contract.",
          original_snippet: null,
          replacement_snippet: null,
        });
      },
    };

    let out = "";
    const code = await runCli(
      ["scan", "--spec", SPEC_PATH, "--docs", DOCS_DIR, "--exclude", "v1/**"],
      {
        stdout: (t) => {
          out += t;
        },
        llmClient: cleanClient,
      },
    );

    expect(code).toBe(EXIT_CODE_CLEAN);
    expect(out).toContain("No high-confidence (`>= 0.85`) documentation contradictions detected.");
  });

  it("fails fast with exit code 1 on Swagger 2.0 spec or missing DOCGUARD_API_KEY", async () => {
    let err1 = "";
    const code1 = await runCli(
      ["scan", "--spec", SWAGGER_V2_PATH, "--docs", DOCS_DIR, "--dry-run"],
      {
        stderr: (t) => {
          err1 += t;
        },
      },
    );
    expect(code1).toBe(EXIT_CODE_ERROR);
    expect(err1).toContain("UNSUPPORTED_VERSION");

    let err2 = "";
    const code2 = await runCli(["scan", "--spec", SPEC_PATH, "--docs", DOCS_DIR], {
      stderr: (t) => {
        err2 += t;
      },
      env: {},
    });
    expect(code2).toBe(EXIT_CODE_ERROR);
    expect(err2).toContain("DOCGUARD_API_KEY");
  });

  it("enforces REPT-02 architectural boundary: src/core/ has ZERO imports from src/cli/", () => {
    const coreFiles = collectTsFiles(path.resolve("src/core"));
    expect(coreFiles.length).toBeGreaterThan(0);
    for (const file of coreFiles) {
      const content = readFileSync(file, "utf8");
      expect(content).not.toMatch(/from\s+["'][^"']*\/cli(?:\/|["'])/);
      expect(content).not.toMatch(/import\s+["'][^"']*\/cli(?:\/|["'])/);
    }
  });

  it("gives clear errors on negative --max-checks and empty --exclude=, and safely fences snippets containing 4+ backticks", async () => {
    let errNeg = "";
    const codeNeg = await runCli(
      ["scan", "--spec", SPEC_PATH, "--docs", DOCS_DIR, "--max-checks", "-5", "--dry-run"],
      {
        stderr: (t) => {
          errNeg += t;
        },
      },
    );
    expect(codeNeg).toBe(EXIT_CODE_ERROR);
    expect(errNeg).toContain('Invalid value for --max-checks: "-5"');

    let errExcl = "";
    const codeExcl = await runCli(
      ["scan", "--spec", SPEC_PATH, "--docs", DOCS_DIR, "--exclude=", "--dry-run"],
      {
        stderr: (t) => {
          errExcl += t;
        },
      },
    );
    expect(codeExcl).toBe(EXIT_CODE_ERROR);
    expect(errExcl).toContain("Missing value for --exclude");

    const { renderMarkdownReport } = await import("../../src/cli/reporter.js");
    const md = renderMarkdownReport({
      specPath: "spec.yaml",
      docsPath: "docs",
      dryRun: false,
      extraction: { specVersion: "3.1.0", servers: [], facts: [], warnings: [] },
      docIndex: {
        docsRoot: "/docs",
        filesScanned: 1,
        filesSkippedOversized: 1,
        files: [],
        totalSymbols: 0,
      },
      candidatePairs: [],
      verification: {
        mode: "agentic",
        totalCandidatePairs: 1,
        checkedPairs: 1,
        cappedPairs: 0,
        erroredPairs: 0,
        filteredLowConfidence: 0,
        rejectedByCritic: 0,
        schemaRepairRetries: 0,
        snippetRepairRetries: 0,
        confirmedFindings: 1,
        rejectedCandidates: [],
        errors: [],
        findings: [
          {
            pairId: "p1",
            filePath: "guide.md",
            absolutePath: "/docs/guide.md",
            isLlmsTxt: false,
            symbolStartLine: 1,
            symbolEndLine: 3,
            windowStartLine: 1,
            windowEndLine: 3,
            category: "WRONG_METHOD",
            severity: "HIGH",
            confidence: 0.96,
            contractCitation: "POST /customers",
            explanation: "Uses PUT instead of POST.",
            diffStatus: "VALID",
            originalSnippet: "````bash\ncurl -X PUT /customers\n````",
            replacementSnippet: "````bash\ncurl -X POST /customers\n````",
          },
        ],
      },
    });
    expect(md).toContain("`````text");
    expect(md).toContain("Oversized Files Skipped (>5 MB)");
  });

  it("generates all 3 reports (report.md, report.html, report.agent.json) via --report-dir in agentic mode", async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "docguard-triple-"));
    try {
      const agenticClient: LlmClient = {
        async verify(prompt) {
          if (prompt.systemPrompt.includes("Adversarial Critic")) {
            return JSON.stringify({
              decision: "APPROVE",
              adjusted_confidence: 0.97,
              critique_notes: "Verified real contradiction against OpenAPI spec.",
            });
          }
          if (
            prompt.userPrompt.includes("guides/customers.mdx") &&
            prompt.userPrompt.includes("POST /customers")
          ) {
            return JSON.stringify({
              is_contradiction: true,
              category: "WRONG_METHOD",
              severity: "HIGH",
              confidence: 0.95,
              contract_citation: "POST /customers",
              explanation: "Simulated contradiction for triple-report test.",
              original_snippet: "curl https://api.acme.com/v2/customers \\",
              replacement_snippet: "curl -X POST https://api.acme.com/v2/customers \\",
            });
          }
          return JSON.stringify({
            is_contradiction: false,
            category: null,
            severity: null,
            confidence: 0.98,
            contract_citation: "",
            explanation: "No contradiction.",
            original_snippet: null,
            replacement_snippet: null,
          });
        },
      };

      let stdout = "";
      const code = await runCli(
        [
          "scan",
          "--spec",
          SPEC_PATH,
          "--docs",
          DOCS_DIR,
          "--exclude",
          "v1/**",
          "--max-checks",
          "3",
          "--report-dir",
          tmpDir,
        ],
        {
          stdout: (t) => {
            stdout += t;
          },
          llmClient: agenticClient,
        },
      );

      expect(code).toBe(EXIT_CODE_DRIFT_FOUND);
      expect(stdout).toContain("report.md");
      expect(stdout).toContain("report.html");
      expect(stdout).toContain("report.agent.json");

      const md = readFileSync(path.join(tmpDir, "report.md"), "utf8");
      const html = readFileSync(path.join(tmpDir, "report.html"), "utf8");
      const agentJson = JSON.parse(readFileSync(path.join(tmpDir, "report.agent.json"), "utf8"));

      expect(md).toContain("Agentic Verification");
      expect(md).toContain("Critic Verification:");
      expect(html).toContain("<!DOCTYPE html>");
      expect(html).toContain("Agentic Verification Trace");
      expect(html).toContain("Copy Agent Fix &amp; PR Prompt");
      expect(html).toContain("Copy All-Findings Agent PR Prompt (1)");
      expect(agentJson.schemaVersion).toBe("1.0");
      expect(agentJson.mode).toBe("agentic");
      expect(agentJson.batchFixPrompt).toContain("open a single focused Pull Request");
      expect(agentJson.findings).toHaveLength(1);
      expect(agentJson.findings[0].patch.status).toBe("VALID");
      expect(agentJson.findings[0].agentFixPrompt).toContain("Reviewer / Critic Insights");
      expect(agentJson.findings[0].agentFixPrompt).toContain("Open a Pull Request");
      expect(agentJson.findings[0].agentTrace.length).toBeGreaterThanOrEqual(3);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
