import { randomUUID } from "node:crypto";

/**
 * Optional, zero-dependency Langfuse REST uploader for DocGuard boolean evals.
 * Activates ONLY when LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY are set.
 * Sends traces + BOOLEAN (0/1) scores via native fetch to /api/public/ingestion.
 */
export async function pushEvalRunToLangfuse(runRecord, env = process.env, fetchImpl = fetch) {
  const publicKey = env.LANGFUSE_PUBLIC_KEY?.trim();
  const secretKey = env.LANGFUSE_SECRET_KEY?.trim();
  if (!publicKey || !secretKey) {
    return { pushed: false, reason: "LANGFUSE keys not configured" };
  }

  const host = (env.LANGFUSE_HOST?.trim() || "https://cloud.langfuse.com").replace(/\/+$/, "");
  const authHeader = `Basic ${Buffer.from(`${publicKey}:${secretKey}`).toString("base64")}`;
  const batch = [];
  const now = new Date().toISOString();

  for (const c of runRecord.cases) {
    const traceId = randomUUID();
    batch.push({
      id: randomUUID(),
      type: "trace-create",
      timestamp: now,
      body: {
        id: traceId,
        name: `docguard-eval:${c.id}`,
        input: {
          caseId: c.id,
          tier: c.tier,
          fragilityArea: c.fragilityArea,
          mode: c.mode,
        },
        output: {
          pass: c.pass,
          flaky: c.flaky,
          checks: c.checks,
          durationMs: c.durationMs,
          tokens: c.tokens,
        },
        metadata: {
          gitSha: runRecord.gitSha,
          model: runRecord.model,
          promptHash: runRecord.promptHash,
          tier: runRecord.tier,
        },
        tags: [
          "docguard-eval",
          `tier:${runRecord.tier}`,
          `area:${c.fragilityArea}`,
          `mode:${c.mode}`,
          c.pass ? "result:PASS" : "result:FAIL",
        ],
      },
    });

    const booleanScores = [
      ["overall_pass", c.pass],
      ["flagged_match", c.checks.flaggedMatch],
      ["diff_valid", c.checks.diffMatch],
      ["security_clean", c.checks.noSecretLeak],
    ];

    for (const [scoreName, boolVal] of booleanScores) {
      batch.push({
        id: randomUUID(),
        type: "score-create",
        timestamp: now,
        body: {
          id: randomUUID(),
          traceId,
          name: scoreName,
          dataType: "BOOLEAN",
          value: boolVal ? 1 : 0,
        },
      });
    }
  }

  try {
    const res = await fetchImpl(`${host}/api/public/ingestion`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: authHeader,
      },
      body: JSON.stringify({ batch }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      const detail = (await res.text()).slice(0, 200);
      return { pushed: false, reason: `HTTP ${res.status}: ${detail}` };
    }
    return { pushed: true, events: batch.length, host };
  } catch (err) {
    return {
      pushed: false,
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}
