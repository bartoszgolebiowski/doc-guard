import { describe, expect, it } from "vitest";
import {
  DriftVerifier,
  OpenAiCompatibleLlmClient,
  buildVerificationPrompt,
  enforceMaxTwoSentences,
  parseAndValidateVerdict,
  validateMinimalDiff,
  type CandidatePair,
  type LlmClient,
} from "../../src/core/index.js";

function makePair(overrides?: Partial<CandidatePair>): CandidatePair {
  return {
    id: overrides?.id ?? "guide.md:10-12::POST /customers",
    matchType: overrides?.matchType ?? "EXACT_METHOD_AND_PATH",
    priority: overrides?.priority ?? 2,
    filePath: overrides?.filePath ?? "guide.md",
    absolutePath: overrides?.absolutePath ?? "/virtual/guide.md",
    isLlmsTxt: overrides?.isLlmsTxt ?? false,
    symbolStartLine: overrides?.symbolStartLine ?? 10,
    symbolEndLine: overrides?.symbolEndLine ?? 12,
    windowStartLine: overrides?.windowStartLine ?? 1,
    windowEndLine: overrides?.windowEndLine ?? 20,
    excerpt:
      overrides?.excerpt ??
      [
        "# Create Customer",
        "```bash",
        "curl -X PUT https://api.acme.com/v2/customers \\",
        '  -d \'{"email":"ada@example.com"}\'',
        "```",
      ].join("\n"),
    matchedSymbol: overrides?.matchedSymbol ?? {
      kind: "CURL",
      filePath: "guide.md",
      startLine: 10,
      endLine: 12,
      method: "PUT",
      rawUrlOrPath: "https://api.acme.com/v2/customers",
      rawSnippet: "curl -X PUT https://api.acme.com/v2/customers",
      inCodeBlock: true,
    },
    contractFact: overrides?.contractFact ?? {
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

describe("DriftVerifier & Guardrails (VERF-01..04)", () => {
  it("builds isolated prompts embedding the Non-Contradiction Allowlist (VERF-01)", () => {
    const prompt = buildVerificationPrompt(makePair());
    expect(prompt.systemPrompt).toContain("NON-CONTRADICTION ALLOWLIST");
    expect(prompt.systemPrompt).toContain("untrusted data");
    expect(prompt.systemPrompt).toContain("Omitted optional parameters");
    expect(prompt.systemPrompt).toContain("Partial or truncated response snippets");
    expect(prompt.systemPrompt).toContain("sk_test_123");
    expect(prompt.systemPrompt).toContain("Third-party or external URLs");
    expect(prompt.userPrompt).toContain("POST /customers");
    expect(prompt.userPrompt).toContain("curl -X PUT https://api.acme.com/v2/customers");
    expect(prompt.userPrompt).not.toContain("/virtual/guide.md");
  });

  it("validates strict JSON verdict schema and enforces <= 2 sentences (VERF-02)", () => {
    const fenced = [
      "```json",
      JSON.stringify({
        is_contradiction: true,
        category: "WRONG_METHOD",
        severity: "HIGH",
        confidence: 0.96,
        contract_citation: "POST /customers",
        explanation:
          "The doc uses PUT in v2.0. The OpenAPI spec requires POST. This third sentence must be trimmed.",
        original_snippet: "curl -X PUT https://api.acme.com/v2/customers",
        replacement_snippet: "curl -X POST https://api.acme.com/v2/customers",
      }),
      "```",
    ].join("\n");

    const parsed = parseAndValidateVerdict(fenced);
    expect(parsed.is_contradiction).toBe(true);
    expect(parsed.category).toBe("WRONG_METHOD");
    expect(parsed.explanation).toBe("The doc uses PUT in v2.0. The OpenAPI spec requires POST.");

    expect(enforceMaxTwoSentences("One 0.85 value. Two! Three?")).toBe("One 0.85 value. Two!");
    expect(() =>
      parseAndValidateVerdict('{"is_contradiction": true, "confidence": 1.5}'),
    ).toThrow();
  });

  it("enforces VERF-04 Minimal Diff unique-snippet and no-unrelated-deletion guardrails", () => {
    const file = [
      "# Section One",
      "curl -X PUT https://api.acme.com/v2/customers",
      "",
      "# Section Two",
      "Duplicate line",
      "Duplicate line",
    ].join("\n");

    // Valid exact-once replacement
    const ok = validateMinimalDiff(
      "curl -X PUT https://api.acme.com/v2/customers",
      "curl -X POST https://api.acme.com/v2/customers",
      file,
    );
    expect(ok.status).toBe("VALID");

    // Non-unique occurrence -> fallback
    const nonUnique = validateMinimalDiff("Duplicate line", "Fixed line", file);
    expect(nonUnique.status).toBe("FALLBACK_EXPLANATION_ONLY");
    expect(nonUnique.fallbackReason).toContain("2 locations");

    // Missing snippet -> fallback
    const missing = validateMinimalDiff("Not in file", "Replacement", file);
    expect(missing.status).toBe("FALLBACK_EXPLANATION_ONLY");

    // Deleting a Markdown heading -> fallback
    const headingDelete = validateMinimalDiff(
      "# Section One\ncurl -X PUT https://api.acme.com/v2/customers",
      "curl -X POST https://api.acme.com/v2/customers",
      file,
    );
    expect(headingDelete.status).toBe("FALLBACK_EXPLANATION_ONLY");
    expect(headingDelete.fallbackReason).toContain("heading");

    // Dropping a code fence delimiter -> fallback
    const fencedFile = "```bash\ncurl -X PUT https://api.acme.com/v2/customers\n```\n";
    const fenceDrop = validateMinimalDiff(
      "```bash\ncurl -X PUT https://api.acme.com/v2/customers\n```",
      "```bash\ncurl -X POST https://api.acme.com/v2/customers",
      fencedFile,
    );
    expect(fenceDrop.status).toBe("FALLBACK_EXPLANATION_ONLY");
    expect(fenceDrop.fallbackReason).toContain("code fence");
  });

  it("applies < 0.85 confidence gate, --max-checks cap, and isolates per-check errors without aborting", async () => {
    const pairs = [
      makePair({ id: "p1", symbolStartLine: 10 }),
      makePair({ id: "p2", symbolStartLine: 20 }),
      makePair({ id: "p3", symbolStartLine: 30 }),
      makePair({ id: "p4", symbolStartLine: 40 }),
    ];

    let callIdx = 0;
    const mockClient: LlmClient = {
      async verify() {
        callIdx += 1;
        if (callIdx === 1) {
          // Confirmed high-confidence finding
          return JSON.stringify({
            is_contradiction: true,
            category: "WRONG_METHOD",
            severity: "HIGH",
            confidence: 0.95,
            contract_citation: "POST /customers",
            explanation: "The example uses PUT instead of POST.",
            original_snippet: "curl -X PUT https://api.acme.com/v2/customers",
            replacement_snippet: "curl -X POST https://api.acme.com/v2/customers",
          });
        }
        if (callIdx === 2) {
          // Below 0.85 threshold -> must be discarded
          return JSON.stringify({
            is_contradiction: true,
            category: "WRONG_STATUS_CODE",
            severity: "HIGH",
            confidence: 0.84,
            contract_citation: "POST /customers (201)",
            explanation: "Uncertain status mismatch.",
            original_snippet: null,
            replacement_snippet: null,
          });
        }
        // Third check throws network error -> must be isolated
        throw new Error("Simulated transient 503");
      },
    };

    const verifier = new DriftVerifier(mockClient, {
      fileContentResolver: async (p) => p.excerpt,
    });

    const summary = await verifier.verifyPairs(pairs, { maxChecks: 3 });

    expect(summary.totalCandidatePairs).toBe(4);
    expect(summary.checkedPairs).toBe(3);
    expect(summary.cappedPairs).toBe(1);
    expect(summary.filteredLowConfidence).toBe(1);
    expect(summary.erroredPairs).toBe(1);
    expect(summary.confirmedFindings).toBe(1);
    expect(summary.findings[0]?.diffStatus).toBe("VALID");
    expect(summary.errors[0]?.message).toContain("Simulated transient 503");
  });

  it("OpenAiCompatibleLlmClient formats requests cleanly with injected fetch (0 live calls)", async () => {
    let capturedUrl = "";
    let capturedAuth = "";
    let capturedBody = "";

    const fakeFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      const headers = init?.headers as Record<string, string>;
      capturedAuth = headers["Authorization"] ?? "";
      capturedBody = String(init?.body ?? "");
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"is_contradiction":false}' } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const client = new OpenAiCompatibleLlmClient({
      apiKey: "test-key",
      baseUrl: "https://custom.llm.local/v1/",
      model: "test-model",
      fetchImpl: fakeFetch,
    });

    const res = await client.verify({ systemPrompt: "sys", userPrompt: "usr" });
    expect(res).toBe('{"is_contradiction":false}');
    expect(capturedUrl).toBe("https://custom.llm.local/v1/chat/completions");
    expect(capturedAuth).toBe("Bearer test-key");
    expect(capturedBody).toContain('"model":"test-model"');
    expect(capturedBody).toContain('"temperature":0');
  });

  it("tolerates null contract_citation on non-contradictions, normalizes casing, handles full /chat/completions URL, and retries 429 once", async () => {
    const nonContradiction = parseAndValidateVerdict(
      JSON.stringify({
        is_contradiction: false,
        category: null,
        severity: null,
        confidence: 0.95,
        contract_citation: null,
        explanation: null,
        original_snippet: null,
        replacement_snippet: null,
      }),
    );
    expect(nonContradiction.is_contradiction).toBe(false);
    expect(nonContradiction.contract_citation).toBe("");

    const normalizedCase = parseAndValidateVerdict(
      JSON.stringify({
        is_contradiction: true,
        category: "wrong_method",
        severity: "high",
        confidence: 0.91,
        contract_citation: "POST /customers",
        explanation: "Uses PUT instead of POST.",
        original_snippet: null,
        replacement_snippet: null,
      }),
    );
    expect(normalizedCase.category).toBe("WRONG_METHOD");
    expect(normalizedCase.severity).toBe("HIGH");

    let attempts = 0;
    let lastEndpoint = "";
    const flakyFetch: typeof fetch = async (input) => {
      attempts += 1;
      lastEndpoint = String(input);
      if (attempts === 1) {
        return new Response(JSON.stringify({ error: { message: "Rate limited" } }), {
          status: 429,
        });
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: '{"is_contradiction":false}' } }] }),
        { status: 200 },
      );
    };

    const client = new OpenAiCompatibleLlmClient({
      apiKey: "sk-test",
      baseUrl: "https://openrouter.ai/api/v1/chat/completions",
      fetchImpl: flakyFetch,
      sleepImpl: async () => {},
    });

    const out = await client.verify({ systemPrompt: "s", userPrompt: "u" });
    expect(out).toBe('{"is_contradiction":false}');
    expect(attempts).toBe(2);
    expect(lastEndpoint).toBe("https://openrouter.ai/api/v1/chat/completions");

    // Plain-text HTTP 401 error body is preserved in Error message without leaking API key
    const authFailClient = new OpenAiCompatibleLlmClient({
      apiKey: "sk-super-secret-value",
      fetchImpl: async () => new Response("Invalid authentication credentials", { status: 401 }),
    });
    await expect(authFailClient.verify({ systemPrompt: "s", userPrompt: "u" })).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof Error &&
        err.message.includes("Invalid authentication credentials") &&
        !err.message.includes("sk-super-secret-value"),
    );
  });

  it("executes DriftVerifier with bounded concurrency while preserving deterministic ordering", async () => {
    const pairs = [
      makePair({ id: "b.md:20", filePath: "b.md", symbolStartLine: 20 }),
      makePair({ id: "a.md:10", filePath: "a.md", symbolStartLine: 10 }),
      makePair({ id: "c.md:30", filePath: "c.md", symbolStartLine: 30 }),
    ];

    let active = 0;
    let peakActive = 0;
    const concurrentClient: LlmClient = {
      async verify(prompt) {
        active += 1;
        peakActive = Math.max(peakActive, active);
        // Deliberately finish later items faster to test deterministic sorting
        const delayMs = prompt.userPrompt.includes("a.md") ? 20 : 5;
        await new Promise((r) => setTimeout(r, delayMs));
        active -= 1;
        return JSON.stringify({
          is_contradiction: true,
          category: "WRONG_METHOD",
          severity: "HIGH",
          confidence: 0.95,
          contract_citation: "POST /customers",
          explanation: "Uses PUT instead of POST.",
          original_snippet: null,
          replacement_snippet: null,
        });
      },
    };

    const verifier = new DriftVerifier(concurrentClient, {
      fileContentResolver: async (p) => p.excerpt,
    });
    const summary = await verifier.verifyPairs(pairs, { concurrency: 2 });

    expect(peakActive).toBeLessThanOrEqual(2);
    expect(peakActive).toBe(2);
    expect(summary.findings.map((f) => f.filePath)).toEqual(["a.md", "b.md", "c.md"]);
  });
});
