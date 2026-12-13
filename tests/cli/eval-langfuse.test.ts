import { describe, expect, it } from "vitest";
import { pushEvalRunToLangfuse } from "../../scripts/lib/langfuse-push.mjs";

const SAMPLE_RUN = {
  gitSha: "abc1234",
  model: "gpt-4o-mini",
  promptHash: "831c7cf4e834",
  tier: "smoke",
  cases: [
    {
      id: "wrong-method",
      tier: "smoke",
      fragilityArea: "F2",
      mode: "agentic",
      pass: true,
      flaky: false,
      tokens: 450,
      durationMs: 900,
      checks: {
        flaggedMatch: true,
        categoryMatch: true,
        diffMatch: true,
        toolCallsMatch: true,
        zeroErrors: true,
        noSecretLeak: true,
      },
    },
  ],
};

describe("Phase 8: Zero-Dependency Langfuse Boolean Eval Uploader", () => {
  it("no-ops cleanly when LANGFUSE keys are absent", async () => {
    const res = await pushEvalRunToLangfuse(SAMPLE_RUN, {});
    expect(res.pushed).toBe(false);
  });

  it("posts trace-create + BOOLEAN (0/1) score-create batch with Basic Auth when keys are set", async () => {
    let capturedUrl = "";
    let capturedAuth = "";
    let capturedBody = "";

    const mockFetch = async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      capturedAuth = String(headers["Authorization"] ?? "");
      capturedBody = String(init?.body ?? "");
      return new Response(JSON.stringify({ successes: [] }), { status: 207 });
    };

    const res = await pushEvalRunToLangfuse(
      SAMPLE_RUN,
      {
        LANGFUSE_PUBLIC_KEY: "pk-lf-test",
        LANGFUSE_SECRET_KEY: "sk-lf-test",
        LANGFUSE_HOST: "https://langfuse.internal.dev/",
      },
      mockFetch as typeof fetch,
    );

    expect(res.pushed).toBe(true);
    expect(capturedUrl).toBe("https://langfuse.internal.dev/api/public/ingestion");
    expect(capturedAuth).toBe(`Basic ${Buffer.from("pk-lf-test:sk-lf-test").toString("base64")}`);

    const parsed = JSON.parse(capturedBody) as {
      batch: { type: string; body: { dataType?: string; value?: number; name?: string } }[];
    };
    expect(parsed.batch).toHaveLength(5); // 1 trace-create + 4 boolean score-create events
    const scores = parsed.batch.filter((e) => e.type === "score-create");
    expect(scores).toHaveLength(4);
    expect(scores.every((s) => s.body.dataType === "BOOLEAN" && s.body.value === 1)).toBe(true);
  });
});
