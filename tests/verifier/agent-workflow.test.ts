import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DriftVerifier,
  OpenAiCompatibleLlmClient,
  selectBalancedPairs,
  type CandidatePair,
  type LlmClient,
} from "../../src/core/index.js";

function makePair(excerpt: string, filePath = "guides/customers.mdx"): CandidatePair {
  return {
    id: `${filePath}:5-7::POST /customers`,
    matchType: "EXACT_METHOD_AND_PATH",
    priority: 2,
    filePath,
    absolutePath: `/virtual/${filePath}`,
    isLlmsTxt: false,
    symbolStartLine: 5,
    symbolEndLine: 7,
    windowStartLine: 1,
    windowEndLine: 15,
    excerpt,
    matchedSymbol: {
      kind: "CURL",
      filePath,
      startLine: 5,
      endLine: 7,
      method: "PUT",
      rawUrlOrPath: "https://api.acme.com/v2/customers",
      rawSnippet: "curl -X PUT https://api.acme.com/v2/customers",
      inCodeBlock: true,
    },
    contractFact: {
      operationKey: "POST /customers",
      method: "POST",
      pathTemplate: "/customers",
      servers: [],
      deprecated: false,
      auth: [],
      parameters: [],
      requestBodies: [],
      responses: [{ statusCode: "201", contentTypes: ["application/json"] }],
    },
  };
}

describe("Agentic Detective -> Critic -> Snippet-Repair Workflow", () => {
  it("repairs malformed Detective JSON via Schema Repair retry and approves via Critic", async () => {
    const doc = "# Create Customer\ncurl -X PUT https://api.acme.com/v2/customers\n";
    let step = 0;

    const client: LlmClient = {
      async verify(prompt) {
        step += 1;
        if (step === 1) {
          // Malformed JSON on first Detective attempt
          return "{ not valid json";
        }
        if (step === 2) {
          // Schema Repair Retry receives error feedback
          expect(prompt.userPrompt).toContain("SCHEMA REPAIR REQUIRED");
          return JSON.stringify({
            is_contradiction: true,
            category: "WRONG_METHOD",
            severity: "HIGH",
            confidence: 0.94,
            contract_citation: "POST /customers",
            explanation: "The example uses PUT instead of POST.",
            original_snippet: "curl -X PUT https://api.acme.com/v2/customers",
            replacement_snippet: "curl -X POST https://api.acme.com/v2/customers",
          });
        }
        // Critic approves
        expect(prompt.systemPrompt).toContain("Adversarial Critic");
        return JSON.stringify({
          decision: "APPROVE",
          adjusted_confidence: 0.96,
          critique_notes: "Verified live curl example contradicts POST /customers.",
          revised_category: null,
          revised_severity: null,
          revised_explanation: null,
          revised_original_snippet: null,
          revised_replacement_snippet: null,
        });
      },
    };

    const verifier = new DriftVerifier(client, {
      mode: "agentic",
      fileContentResolver: async () => doc,
    });

    const summary = await verifier.verifyPairs([makePair(doc)]);
    expect(summary.mode).toBe("agentic");
    expect(summary.schemaRepairRetries).toBe(1);
    expect(summary.confirmedFindings).toBe(1);
    expect(summary.findings[0]?.confidence).toBe(0.96);
    expect(summary.findings[0]?.criticNotes).toContain("Verified live curl example");
    expect(summary.findings[0]?.agentTrace?.map((t) => t.stage)).toEqual([
      "DETECTIVE",
      "SCHEMA_REPAIR",
      "CRITIC",
      "CONFIDENCE_GATE",
      "MINIMAL_DIFF_CHECK",
    ]);
  });

  it("rejects historical/allowlist false positives via Adversarial Critic", async () => {
    const doc = "# Upgrade v2 to v3\nIn v2, `PUT /v2/customers` was used; in v3 use POST.\n";
    let step = 0;

    const client: LlmClient = {
      async verify() {
        step += 1;
        if (step === 1) {
          return JSON.stringify({
            is_contradiction: true,
            category: "WRONG_METHOD",
            severity: "HIGH",
            confidence: 0.89,
            contract_citation: "POST /customers",
            explanation: "Mentions PUT /v2/customers.",
            original_snippet: "PUT /v2/customers",
            replacement_snippet: "POST /v2/customers",
          });
        }
        return JSON.stringify({
          decision: "REJECT",
          adjusted_confidence: 0.15,
          critique_notes:
            "Historical v2-to-v3 migration note explicitly describing legacy behavior.",
          revised_category: null,
          revised_severity: null,
          revised_explanation: null,
          revised_original_snippet: null,
          revised_replacement_snippet: null,
        });
      },
    };

    const verifier = new DriftVerifier(client, {
      mode: "agentic",
      fileContentResolver: async () => doc,
    });

    const summary = await verifier.verifyPairs([makePair(doc, "upgrade-v2-to-v3.mdx")]);
    expect(summary.confirmedFindings).toBe(0);
    expect(summary.rejectedByCritic).toBe(1);
    expect(summary.rejectedCandidates[0]?.reason).toBe("CRITIC_REJECTED");
    expect(summary.rejectedCandidates[0]?.critiqueNotes).toContain("Historical");
  });

  it("self-heals non-unique original_snippet via Snippet Disambiguation Retry", async () => {
    const doc = [
      "# Section A",
      "curl -X PUT https://api.acme.com/v2/customers",
      "",
      "# Section B (Create Customer)",
      "# Unique comment before second curl",
      "curl -X PUT https://api.acme.com/v2/customers",
    ].join("\n");

    let step = 0;
    const client: LlmClient = {
      async verify(prompt) {
        step += 1;
        if (step === 1) {
          return JSON.stringify({
            is_contradiction: true,
            category: "WRONG_METHOD",
            severity: "HIGH",
            confidence: 0.95,
            contract_citation: "POST /customers",
            explanation: "Uses PUT instead of POST.",
            // Non-unique snippet (appears twice in file!)
            original_snippet: "curl -X PUT https://api.acme.com/v2/customers",
            replacement_snippet: "curl -X POST https://api.acme.com/v2/customers",
          });
        }
        if (step === 2) {
          return JSON.stringify({
            decision: "APPROVE",
            adjusted_confidence: 0.95,
            critique_notes: "Confirmed real method mismatch.",
          });
        }
        // Step 3: Snippet Repair agent expands snippet with surrounding unique line
        expect(prompt.systemPrompt).toContain("Minimal Diff Snippet Repair Agent");
        expect(prompt.userPrompt).toContain("matched 2 locations");
        return JSON.stringify({
          original_snippet:
            "# Unique comment before second curl\ncurl -X PUT https://api.acme.com/v2/customers",
          replacement_snippet:
            "# Unique comment before second curl\ncurl -X POST https://api.acme.com/v2/customers",
        });
      },
    };

    const verifier = new DriftVerifier(client, {
      mode: "agentic",
      fileContentResolver: async () => doc,
    });

    const summary = await verifier.verifyPairs([makePair(doc)]);
    expect(summary.confirmedFindings).toBe(1);
    expect(summary.snippetRepairRetries).toBe(1);
    expect(summary.findings[0]?.diffStatus).toBe("VALID");
    expect(summary.findings[0]?.originalSnippet).toContain("# Unique comment before second curl");
  });

  it("honors Critic omit_diff: true, balances Priority-1 vs Priority-2 checks, caches checkpoints, and falls back to fallbackModel", async () => {
    // 1. Balanced selection prevents 8 unmatched-path pairs from starving Priority-2 curl pairs
    const mixed: CandidatePair[] = [
      ...Array.from({ length: 8 }, (_, i) => ({
        ...makePair(`unmatched ${i}`, `u${i}.md`),
        id: `u${i}`,
        matchType: "UNMATCHED_SPEC_ORIGIN_PATH" as const,
        priority: 1,
      })),
      ...Array.from({ length: 6 }, (_, i) => ({
        ...makePair(`curl ${i}`, `c${i}.md`),
        id: `c${i}`,
        matchType: "EXACT_METHOD_AND_PATH" as const,
        priority: 2,
      })),
    ];
    const selected = selectBalancedPairs(mixed, 10);
    expect(selected).toHaveLength(10);
    expect(selected.filter((p) => p.matchType === "UNMATCHED_SPEC_ORIGIN_PATH")).toHaveLength(4);
    expect(selected.filter((p) => p.matchType === "EXACT_METHOD_AND_PATH")).toHaveLength(6);

    // 2. Critic omit_diff: true suppresses unsafe diff + checkpoint cache avoids LLM calls on 2nd run
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "docguard-ckpt-"));
    const cacheFile = path.join(tmpDir, "checkpoint.json");
    try {
      const doc = "# OAuth\ncurl -X POST https://api.acme.com/oauth/token\n";
      let llmCalls = 0;
      const client: LlmClient = {
        async verify(prompt) {
          llmCalls += 1;
          if (prompt.systemPrompt.includes("Adversarial Critic")) {
            return JSON.stringify({
              decision: "REVISE",
              adjusted_confidence: 0.9,
              critique_notes:
                "Absent from OpenAPI spec, but GET /oauth/grants is unrelated; omit diff.",
              omit_diff: true,
            });
          }
          return JSON.stringify({
            is_contradiction: true,
            category: "REMOVED_OR_RENAMED_PATH",
            severity: "HIGH",
            confidence: 0.9,
            contract_citation: "POST /oauth/token absent from spec",
            explanation: "Documented endpoint is absent from the OpenAPI spec.",
            original_snippet: "curl -X POST https://api.acme.com/oauth/token",
            replacement_snippet: "curl -X GET https://api.acme.com/oauth/grants",
          });
        },
      };

      const verifier = new DriftVerifier(client, {
        mode: "agentic",
        cachePath: cacheFile,
        fileContentResolver: async () => doc,
      });

      const run1 = await verifier.verifyPairs([makePair(doc)]);
      expect(run1.confirmedFindings).toBe(1);
      expect(run1.findings[0]?.diffStatus).toBe("NOT_PROVIDED");
      expect(run1.findings[0]?.replacementSnippet).toBeUndefined();
      expect(llmCalls).toBe(2);

      // Second run hits checkpoint cache -> 0 new LLM calls!
      const run2 = await verifier.verifyPairs([makePair(doc)]);
      expect(run2.confirmedFindings).toBe(1);
      expect(llmCalls).toBe(2);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }

    // 3. Fallback model used on final retry after timeouts
    const usedModels: string[] = [];
    const fallbackClient = new OpenAiCompatibleLlmClient({
      apiKey: "sk-test",
      model: "primary-slow-model",
      fallbackModel: "fast-fallback-model",
      maxRetries: 2,
      sleepImpl: async () => {},
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as { model: string };
        usedModels.push(body.model);
        if (usedModels.length < 3) {
          throw new Error("Simulated timeout");
        }
        return new Response(
          JSON.stringify({ choices: [{ message: { content: '{"is_contradiction":false}' } }] }),
          { status: 200 },
        );
      },
    });
    await fallbackClient.verify({ systemPrompt: "s", userPrompt: "u" });
    expect(usedModels).toEqual(["primary-slow-model", "primary-slow-model", "fast-fallback-model"]);
  });
});
