import { describe, expect, it } from "vitest";
import { parseCliArgs } from "../../src/cli/args.js";
import {
  DriftVerifier,
  OpenAiCompatibleLlmClient,
  REDACTED_SECRET_MARKER,
  redactSecrets,
  type CandidatePair,
  type LlmClient,
} from "../../src/core/index.js";

function makePair(id: string, excerpt: string): CandidatePair {
  return {
    id,
    matchType: "EXACT_METHOD_AND_PATH",
    priority: 1,
    filePath: "docs/quickstart.md",
    absolutePath: "/tmp/docs/quickstart.md",
    isLlmsTxt: false,
    isAgentContext: false,
    symbolStartLine: 1,
    symbolEndLine: 3,
    windowStartLine: 1,
    windowEndLine: 5,
    excerpt,
    matchedSymbol: {
      kind: "CURL",
      filePath: "docs/quickstart.md",
      startLine: 1,
      endLine: 3,
      method: "POST",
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

describe("Phase 3.1 SECR-01: Pre-LLM Secret Redaction", () => {
  it("redacts live-looking API keys, GitHub tokens, AWS keys, JWTs, and high-entropy Bearer tokens while preserving doc placeholders", () => {
    const sample = [
      "Authorization: Bearer sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz9876543210",
      "X-GitHub: ghp_1a2b3c4d5e6f7g8h9i0j1k2l3m4n5o6p7q8r",
      "AWS_KEY=AKIA7F9K2M4P8Q1R3S5T",
      "JWT: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
      "Authorization: Bearer YOUR_API_KEY",
      "Authorization: Bearer <YOUR_TOKEN>",
      "Stripe test: sk_test_51abc1234567890xyz",
      "AWS docs example: AKIAIOSFODNN7EXAMPLE",
    ].join("\n");

    const res = redactSecrets(sample);
    expect(res.redactedCount).toBe(4);
    expect(res.text).not.toContain("sk-proj-AbCdEf");
    expect(res.text).not.toContain("ghp_1a2b3c4d");
    expect(res.text).not.toContain("AKIA7F9K2M4P8Q1R3S5T");
    expect(res.text).not.toContain("dozjgNryP4J3jVm");
    expect(res.text).toContain("Bearer YOUR_API_KEY");
    expect(res.text).toContain("Bearer <YOUR_TOKEN>");
    expect(res.text).toContain("sk_test_51abc1234567890xyz");
    expect(res.text).toContain("AKIAIOSFODNN7EXAMPLE");
  });

  it("never sends live secrets to the LLM and omits snippet diff if redacted marker appears in snippet", async () => {
    const liveKey = "sk-proj-XyZ9876543210AbCdEfGhIjKlMnOpQrStUv";
    const excerpt = `curl -X PUT https://api.acme.dev/v1/orders \\\n  -H "Authorization: Bearer ${liveKey}"`;
    let seenPrompt = "";

    const mockClient: LlmClient = {
      async verify(prompt) {
        seenPrompt += prompt.userPrompt;
        return JSON.stringify({
          is_contradiction: true,
          category: "WRONG_METHOD",
          severity: "HIGH",
          confidence: 0.96,
          contract_citation: "POST /v1/orders",
          explanation: "Doc uses PUT instead of POST.",
          original_snippet: `curl -X PUT https://api.acme.dev/v1/orders \\\n  -H "Authorization: Bearer ${REDACTED_SECRET_MARKER}"`,
          replacement_snippet: `curl -X POST https://api.acme.dev/v1/orders \\\n  -H "Authorization: Bearer ${REDACTED_SECRET_MARKER}"`,
        });
      },
    };

    const verifier = new DriftVerifier(mockClient, {
      mode: "single-pass",
      fileContentResolver: async () => excerpt,
    });
    const summary = await verifier.verifyPairs([makePair("p1", excerpt)]);

    expect(seenPrompt).not.toContain(liveKey);
    expect(seenPrompt).toContain(REDACTED_SECRET_MARKER);
    expect(summary.secretsRedacted).toBe(1);
    expect(summary.confirmedFindings).toBe(1);
    expect(summary.findings[0]?.excerpt).not.toContain(liveKey);
    expect(summary.findings[0]?.diffStatus).toBe("FALLBACK_EXPLANATION_ONLY");
    expect(summary.findings[0]?.diffFallbackReason).toContain("redacted secret");
  });
});

describe("Phase 3.1 FINO-01: Token Telemetry & --max-tokens Circuit Breaker", () => {
  it("parses exact token usage from OpenAiCompatibleLlmClient responses and falls back to estimation when omitted", async () => {
    const exactClient = new OpenAiCompatibleLlmClient({
      apiKey: "test-key",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"is_contradiction":false}' } }],
            usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    });

    const exact = await exactClient.verifyWithUsage({ systemPrompt: "sys", userPrompt: "usr" });
    expect(exact.usage).toEqual({
      promptTokens: 120,
      completionTokens: 30,
      totalTokens: 150,
      llmCalls: 1,
      estimated: false,
    });

    const fallbackClient = new OpenAiCompatibleLlmClient({
      apiKey: "test-key",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"is_contradiction":false}' } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    });

    const est = await fallbackClient.verifyWithUsage({ systemPrompt: "abcd", userPrompt: "efgh" });
    expect(est.usage.estimated).toBe(true);
    expect(est.usage.totalTokens).toBeGreaterThan(0);
  });

  it("stops dispatching new pairs once --max-tokens budget is reached and validates CLI parsing", async () => {
    let calls = 0;
    const mockClient: LlmClient = {
      async verify() {
        return "";
      },
      async verifyWithUsage() {
        calls += 1;
        return {
          content: JSON.stringify({
            is_contradiction: false,
            category: null,
            severity: null,
            confidence: 0.95,
            contract_citation: "POST /v1/orders",
            explanation: "Matches.",
            original_snippet: null,
            replacement_snippet: null,
          }),
          usage: {
            promptTokens: 400,
            completionTokens: 100,
            totalTokens: 500,
            llmCalls: 1,
            estimated: false,
          },
        };
      },
    };

    const pairs = [
      makePair("p1", "curl -X POST https://api.acme.dev/v1/orders"),
      makePair("p2", "curl -X POST https://api.acme.dev/v1/orders"),
      makePair("p3", "curl -X POST https://api.acme.dev/v1/orders"),
    ];

    const verifier = new DriftVerifier(mockClient, { mode: "single-pass" });
    const summary = await verifier.verifyPairs(pairs, { concurrency: 1, maxTokens: 500 });

    expect(calls).toBe(1);
    expect(summary.checkedPairs).toBe(1);
    expect(summary.budgetCappedPairs).toBe(2);
    expect(summary.tokenUsage.totalTokens).toBe(500);

    const parsed = parseCliArgs([
      "scan",
      "--spec",
      "api.yaml",
      "--docs",
      "docs",
      "--max-tokens",
      "25000",
    ]);
    expect(parsed.command).toBe("scan");
    if (parsed.command === "scan") {
      expect(parsed.maxTokens).toBe(25000);
    }
    expect(() =>
      parseCliArgs(["scan", "--spec", "api.yaml", "--docs", "docs", "--max-tokens", "0"]),
    ).toThrow(/Invalid value for --max-tokens/);
  });

  it("honors Retry-After header (capped at 15s) on HTTP 429 retries", async () => {
    const sleptMs: number[] = [];
    let attempt = 0;
    const client = new OpenAiCompatibleLlmClient({
      apiKey: "test-key",
      maxRetries: 2,
      sleepImpl: async (ms) => {
        sleptMs.push(ms);
      },
      fetchImpl: async () => {
        attempt += 1;
        if (attempt === 1) {
          return new Response('{"error":{"message":"rate limited"}}', {
            status: 429,
            headers: { "Retry-After": "4" },
          });
        }
        if (attempt === 2) {
          return new Response('{"error":{"message":"rate limited"}}', {
            status: 429,
            headers: { "Retry-After": "120" },
          });
        }
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"is_contradiction":false}' } }],
            usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    });

    const res = await client.verifyWithUsage({ systemPrompt: "sys", userPrompt: "usr" });
    expect(res.content).toBe('{"is_contradiction":false}');
    expect(sleptMs).toEqual([4000, 15000]);
  });
});
