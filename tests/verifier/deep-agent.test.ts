import { describe, expect, it } from "vitest";
import { parseCliArgs } from "../../src/cli/args.js";
import {
  DriftVerifier,
  OpenAiCompatibleLlmClient,
  REDACTED_SECRET_MARKER,
  type CandidatePair,
  type ChatMessage,
  type ExtractionResult,
  type LlmClient,
} from "../../src/core/index.js";

function makePair(excerpt: string): CandidatePair {
  return {
    id: "docs/guide.md:45-47::POST /v1/orders",
    matchType: "EXACT_METHOD_AND_PATH",
    priority: 1,
    filePath: "docs/guide.md",
    absolutePath: "/tmp/docs/guide.md",
    isLlmsTxt: false,
    isAgentContext: false,
    symbolStartLine: 45,
    symbolEndLine: 47,
    windowStartLine: 35,
    windowEndLine: 55,
    excerpt,
    matchedSymbol: {
      kind: "CURL",
      filePath: "docs/guide.md",
      startLine: 45,
      endLine: 47,
      method: "PUT",
      rawUrlOrPath: "https://api.acme.dev/v1/orders",
      rawSnippet: excerpt,
      inCodeBlock: true,
      codeBlockLang: "bash",
    },
    contractFact: {
      operationKey: "POST /v1/orders",
      method: "POST",
      pathTemplate: "/v1/orders",
      servers: [],
      deprecated: false,
      auth: [],
      parameters: [],
      requestBodies: [],
      responses: [],
    },
  };
}

describe("Phase 7: Deep Investigation Agent (Goal / AC / DoD + Native Tool Calling)", () => {
  it("uses read_doc_lines to discover out-of-window migration header and REJECT false positive while redacting secrets", async () => {
    const liveKey = "sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz9876543210";
    const fullFile = [
      "# Legacy v1 Migration Guide (Historical Reference Only)",
      `> Note: Do not copy old v1 key ${liveKey}`,
      ...Array.from({ length: 42 }, (_, i) => `Line ${i + 3} filler`),
      "curl -X PUT https://api.acme.dev/v1/orders",
    ].join("\n");

    const seenToolResults: string[] = [];
    let toolTurn = 0;

    const mockClient: LlmClient = {
      async verify() {
        return JSON.stringify({
          is_contradiction: true,
          category: "WRONG_METHOD",
          severity: "HIGH",
          confidence: 0.92,
          contract_citation: "POST /v1/orders",
          explanation: "Doc uses PUT instead of POST.",
          original_snippet: "curl -X PUT https://api.acme.dev/v1/orders",
          replacement_snippet: "curl -X POST https://api.acme.dev/v1/orders",
        });
      },
      async chatWithTools(messages: readonly ChatMessage[]) {
        toolTurn += 1;
        if (toolTurn === 1) {
          return {
            content: null,
            toolCalls: [
              {
                id: "call_1",
                name: "read_doc_lines",
                arguments: JSON.stringify({ start_line: 1, end_line: 5 }),
              },
            ],
            usage: {
              promptTokens: 200,
              completionTokens: 20,
              totalTokens: 220,
              llmCalls: 1,
              estimated: false,
            },
          };
        }
        const toolMsg = messages.find((m) => m.role === "tool");
        if (toolMsg && toolMsg.role === "tool") {
          seenToolResults.push(toolMsg.content);
        }
        return {
          content: null,
          toolCalls: [
            {
              id: "call_2",
              name: "submit_verdict",
              arguments: JSON.stringify({
                decision: "REJECT",
                confidence: 0.1,
                critique_notes:
                  "AC-1 verified via read_doc_lines: file is a historical v1 migration guide.",
              }),
            },
          ],
          usage: {
            promptTokens: 250,
            completionTokens: 30,
            totalTokens: 280,
            llmCalls: 1,
            estimated: false,
          },
        };
      },
    };

    const verifier = new DriftVerifier(mockClient, {
      mode: "deep",
      fileContentResolver: async () => fullFile,
    });
    const summary = await verifier.verifyPairs([
      makePair("curl -X PUT https://api.acme.dev/v1/orders"),
    ]);

    expect(summary.confirmedFindings).toBe(0);
    expect(summary.rejectedByCritic).toBe(1);
    expect(summary.secretsRedacted).toBe(1);
    expect(seenToolResults[0]).toContain("Legacy v1 Migration Guide");
    expect(seenToolResults[0]).not.toContain(liveKey);
    expect(seenToolResults[0]).toContain(REDACTED_SECRET_MARKER);
    expect(summary.rejectedCandidates[0]?.agentTrace.some((s) => s.stage === "TOOL_CALL")).toBe(
      true,
    );
  });

  it("uses lookup_openapi_op and test_minimal_diff to satisfy AC-2 & AC-4 before calling submit_verdict(APPROVE)", async () => {
    const fullFile = [
      "# Orders Quickstart",
      "```bash",
      "curl -X PUT https://api.acme.dev/v1/orders",
      "```",
    ].join("\n");

    const extraction: ExtractionResult = {
      specVersion: "3.1.0",
      servers: [],
      warnings: [],
      facts: [
        {
          operationKey: "POST /v1/orders",
          method: "POST",
          pathTemplate: "/v1/orders",
          servers: [],
          deprecated: false,
          auth: [],
          parameters: [],
          requestBodies: [],
          responses: [],
        },
      ],
    };

    let turn = 0;
    const mockClient: LlmClient = {
      async verify() {
        return JSON.stringify({
          is_contradiction: true,
          category: "WRONG_METHOD",
          severity: "HIGH",
          confidence: 0.94,
          contract_citation: "POST /v1/orders",
          explanation: "Doc uses PUT instead of POST.",
          original_snippet: "curl -X PUT https://api.acme.dev/v1/orders",
          replacement_snippet: "curl -X POST https://api.acme.dev/v1/orders",
        });
      },
      async chatWithTools() {
        turn += 1;
        if (turn === 1) {
          return {
            content: null,
            toolCalls: [
              {
                id: "c1",
                name: "lookup_openapi_op",
                arguments: JSON.stringify({ query: "orders" }),
              },
              {
                id: "c2",
                name: "test_minimal_diff",
                arguments: JSON.stringify({
                  original_snippet: "curl -X PUT https://api.acme.dev/v1/orders",
                  replacement_snippet: "curl -X POST https://api.acme.dev/v1/orders",
                }),
              },
            ],
            usage: {
              promptTokens: 200,
              completionTokens: 40,
              totalTokens: 240,
              llmCalls: 1,
              estimated: false,
            },
          };
        }
        return {
          content: null,
          toolCalls: [
            {
              id: "c3",
              name: "submit_verdict",
              arguments: JSON.stringify({
                decision: "APPROVE",
                confidence: 0.97,
                category: "WRONG_METHOD",
                severity: "HIGH",
                contract_citation: "POST /v1/orders",
                explanation: "OpenAPI only defines POST /v1/orders; PUT fails at runtime.",
                critique_notes:
                  "AC-2 verified via lookup_openapi_op; AC-4 verified VALID via test_minimal_diff.",
                original_snippet: "curl -X PUT https://api.acme.dev/v1/orders",
                replacement_snippet: "curl -X POST https://api.acme.dev/v1/orders",
                omit_diff: false,
              }),
            },
          ],
          usage: {
            promptTokens: 300,
            completionTokens: 50,
            totalTokens: 350,
            llmCalls: 1,
            estimated: false,
          },
        };
      },
    };

    const verifier = new DriftVerifier(mockClient, {
      mode: "deep",
      deepContext: { extraction },
      fileContentResolver: async () => fullFile,
    });
    const summary = await verifier.verifyPairs([
      makePair("curl -X PUT https://api.acme.dev/v1/orders"),
    ]);

    expect(summary.confirmedFindings).toBe(1);
    expect(summary.findings[0]?.diffStatus).toBe("VALID");
    expect(summary.findings[0]?.confidence).toBe(0.97);
    expect(summary.findings[0]?.agentTrace?.filter((t) => t.stage === "TOOL_CALL").length).toBe(2);
  });

  it("parses --deep and --max-steps CLI flags and handles OpenAiCompatibleLlmClient.chatWithTools", async () => {
    const parsed = parseCliArgs([
      "scan",
      "--spec",
      "api.yaml",
      "--docs",
      "docs",
      "--deep",
      "--max-steps",
      "6",
    ]);
    expect(parsed.command).toBe("scan");
    if (parsed.command === "scan") {
      expect(parsed.deep).toBe(true);
      expect(parsed.maxSteps).toBe(6);
    }

    const client = new OpenAiCompatibleLlmClient({
      apiKey: "test-key",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    {
                      id: "tc_1",
                      type: "function",
                      function: {
                        name: "read_doc_lines",
                        arguments: '{"start_line":1,"end_line":10}',
                      },
                    },
                  ],
                },
              },
            ],
            usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    });

    const res = await client.chatWithTools([{ role: "user", content: "investigate" }], []);
    expect(res.toolCalls).toHaveLength(1);
    expect(res.toolCalls[0]?.name).toBe("read_doc_lines");
    expect(res.usage.totalTokens).toBe(120);
  });

  it("enforces AC-4 DoD programmatically by rejecting non-unique submit_verdict snippets and forcing a clean retry", async () => {
    const fullFile = [
      "# Example A",
      "curl -X PUT https://api.acme.dev/v1/orders",
      "# Example B",
      "curl -X PUT https://api.acme.dev/v1/orders",
    ].join("\n");

    let step = 0;
    const mockClient: LlmClient = {
      async verify() {
        return JSON.stringify({
          is_contradiction: true,
          category: "WRONG_METHOD",
          severity: "HIGH",
          confidence: 0.94,
          contract_citation: "POST /v1/orders",
          explanation: "Doc uses PUT instead of POST.",
          original_snippet: "curl -X PUT https://api.acme.dev/v1/orders",
          replacement_snippet: "curl -X POST https://api.acme.dev/v1/orders",
        });
      },
      async chatWithTools(messages: readonly ChatMessage[]) {
        step += 1;
        if (step === 1) {
          // Non-unique snippet appears twice in fullFile -> DoD gate must reject!
          return {
            content: null,
            toolCalls: [
              {
                id: "s1",
                name: "submit_verdict",
                arguments: JSON.stringify({
                  decision: "APPROVE",
                  confidence: 0.96,
                  category: "WRONG_METHOD",
                  severity: "HIGH",
                  contract_citation: "POST /v1/orders",
                  explanation: "Doc uses PUT instead of POST.",
                  critique_notes: "Initial submit without unique context.",
                  original_snippet: "curl -X PUT https://api.acme.dev/v1/orders",
                  replacement_snippet: "curl -X POST https://api.acme.dev/v1/orders",
                  omit_diff: false,
                }),
              },
            ],
            usage: {
              promptTokens: 150,
              completionTokens: 40,
              totalTokens: 190,
              llmCalls: 1,
              estimated: false,
            },
          };
        }
        // Verify DoD feedback arrived in tool message
        const dodToolMsg = messages.find(
          (m) => m.role === "tool" && m.content.includes('"dod_failed":true'),
        );
        expect(dodToolMsg).toBeDefined();
        return {
          content: null,
          toolCalls: [
            {
              id: "s2",
              name: "submit_verdict",
              arguments: JSON.stringify({
                decision: "APPROVE",
                confidence: 0.97,
                category: "WRONG_METHOD",
                severity: "HIGH",
                contract_citation: "POST /v1/orders",
                explanation: "Doc uses PUT instead of POST.",
                critique_notes: "Expanded snippet with unique heading context to satisfy AC-4.",
                original_snippet: "# Example A\ncurl -X PUT https://api.acme.dev/v1/orders",
                replacement_snippet: "# Example A\ncurl -X POST https://api.acme.dev/v1/orders",
                omit_diff: false,
              }),
            },
          ],
          usage: {
            promptTokens: 200,
            completionTokens: 50,
            totalTokens: 250,
            llmCalls: 1,
            estimated: false,
          },
        };
      },
    };

    const verifier = new DriftVerifier(mockClient, {
      mode: "deep",
      fileContentResolver: async () => fullFile,
    });
    const summary = await verifier.verifyPairs([
      makePair("curl -X PUT https://api.acme.dev/v1/orders"),
    ]);

    expect(step).toBe(2);
    expect(summary.confirmedFindings).toBe(1);
    expect(summary.findings[0]?.diffStatus).toBe("VALID");
    expect(summary.findings[0]?.originalSnippet).toContain("# Example A");
    expect(
      summary.findings[0]?.agentTrace?.some((t) => t.outcome.startsWith("DOD_GATE_RETRY")),
    ).toBe(true);
  });
});
