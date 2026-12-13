import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CandidatePair } from "../types.js";
import {
  addTokenUsage,
  createEmptyTokenUsage,
  runAgenticVerification,
  type AgentWorkflowOutcome,
} from "./agent-workflow.js";
import type { DeepInvestigationContext } from "./deep-agent.js";
import { serializeCompactContractPayload } from "./prompt-builder.js";
import type {
  FindingSeverity,
  LlmClient,
  RejectedCandidateRecord,
  VerificationErrorRecord,
  VerificationMode,
  VerificationSummary,
  VerifiedFinding,
} from "./types.js";

export const DEFAULT_CONFIDENCE_THRESHOLD = 0.85;
export const DEFAULT_CONCURRENCY = 5;

export interface DriftVerifierOptions {
  readonly confidenceThreshold?: number;
  readonly maxChecks?: number;
  readonly concurrency?: number;
  readonly mode?: VerificationMode;
  readonly deepMaxSteps?: number;
  readonly deepContext?: DeepInvestigationContext;
  readonly cachePath?: string;
  readonly fileContentResolver?: (pair: CandidatePair) => Promise<string>;
}

const SEVERITY_ORDER: Record<FindingSeverity, number> = {
  HIGH: 0,
  MEDIUM: 1,
  LOW: 2,
};

/**
 * Selects up to `limit` candidate pairs deterministically without allowing a burst of
 * UNMATCHED_SPEC_ORIGIN_PATH pairs to starve Priority-2 executable code-block checks.
 */
export function selectBalancedPairs(
  pairs: readonly CandidatePair[],
  limit: number,
): readonly CandidatePair[] {
  if (limit >= pairs.length) {
    return pairs;
  }
  const unmatched = pairs.filter((p) => p.matchType === "UNMATCHED_SPEC_ORIGIN_PATH");
  const others = pairs.filter((p) => p.matchType !== "UNMATCHED_SPEC_ORIGIN_PATH");

  if (unmatched.length === 0 || others.length === 0) {
    return pairs.slice(0, limit);
  }

  // Cap unmatched-origin pairs to at most 40% of the check budget when other pairs exist
  const maxUnmatched = Math.min(unmatched.length, Math.max(1, Math.floor(limit * 0.4)));
  const selectedUnmatched = unmatched.slice(0, maxUnmatched);
  const remaining = limit - selectedUnmatched.length;
  const selectedOthers = others.slice(0, remaining);
  const combined = [...selectedUnmatched, ...selectedOthers];

  // If `others` had fewer items than `remaining`, top up from remaining unmatched
  if (combined.length < limit) {
    combined.push(...unmatched.slice(maxUnmatched, maxUnmatched + (limit - combined.length)));
  }

  return combined;
}

function computePairCacheKey(pair: CandidatePair, mode: VerificationMode): string {
  const hash = createHash("sha256")
    .update(mode)
    .update("\0")
    .update(pair.id)
    .update("\0")
    .update(pair.excerpt)
    .update("\0")
    .update(serializeCompactContractPayload(pair))
    .digest("hex");
  return `${pair.id}::${hash.slice(0, 16)}`;
}

async function loadCheckpointCache(
  cachePath: string | undefined,
): Promise<Record<string, AgentWorkflowOutcome>> {
  if (!cachePath) {
    return {};
  }
  try {
    const raw = await readFile(cachePath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, AgentWorkflowOutcome>)
      : {};
  } catch {
    return {};
  }
}

async function saveCheckpointCache(
  cachePath: string | undefined,
  cache: Record<string, AgentWorkflowOutcome>,
): Promise<void> {
  if (!cachePath) {
    return;
  }
  try {
    await mkdir(path.dirname(path.resolve(cachePath)), { recursive: true });
    await writeFile(cachePath, JSON.stringify(cache, null, 2), "utf8");
  } catch {
    // Non-fatal: cache persistence failure should never abort audit reporting
  }
}

async function defaultFileContentResolver(pair: CandidatePair): Promise<string> {
  try {
    return await readFile(pair.absolutePath, "utf8");
  } catch {
    return pair.excerpt;
  }
}

export class DriftVerifier {
  private readonly llmClient: LlmClient;
  private readonly confidenceThreshold: number;
  private readonly defaultMode: VerificationMode;
  private readonly defaultDeepMaxSteps?: number;
  private readonly defaultDeepContext?: DeepInvestigationContext;
  private readonly defaultCachePath?: string;
  private readonly fileContentResolver: (pair: CandidatePair) => Promise<string>;

  constructor(llmClient: LlmClient, options?: Omit<DriftVerifierOptions, "maxChecks">) {
    this.llmClient = llmClient;
    this.confidenceThreshold = options?.confidenceThreshold ?? DEFAULT_CONFIDENCE_THRESHOLD;
    this.defaultMode = options?.mode ?? "single-pass";
    this.defaultDeepMaxSteps = options?.deepMaxSteps;
    this.defaultDeepContext = options?.deepContext;
    this.defaultCachePath = options?.cachePath;
    this.fileContentResolver = options?.fileContentResolver ?? defaultFileContentResolver;
  }

  async verifyPairs(
    pairs: readonly CandidatePair[],
    options?: {
      readonly maxChecks?: number;
      readonly maxTokens?: number;
      readonly concurrency?: number;
      readonly mode?: VerificationMode;
      readonly deepMaxSteps?: number;
      readonly deepContext?: DeepInvestigationContext;
      readonly cachePath?: string;
    },
  ): Promise<VerificationSummary> {
    const mode = options?.mode ?? this.defaultMode;
    const deepMaxSteps = options?.deepMaxSteps ?? this.defaultDeepMaxSteps;
    const deepContext = options?.deepContext ?? this.defaultDeepContext;
    const cachePath = options?.cachePath ?? this.defaultCachePath;
    const maxTokens = options?.maxTokens;
    const totalCandidatePairs = pairs.length;
    const limit =
      options?.maxChecks !== undefined && options.maxChecks >= 0
        ? Math.min(options.maxChecks, totalCandidatePairs)
        : totalCandidatePairs;

    const pairsToCheck = selectBalancedPairs(pairs, limit);
    const cappedPairs = totalCandidatePairs - pairsToCheck.length;
    const concurrency = Math.max(1, options?.concurrency ?? DEFAULT_CONCURRENCY);
    const checkpointCache = await loadCheckpointCache(cachePath);
    let cacheDirty = false;

    const findings: VerifiedFinding[] = [];
    const rejectedCandidates: RejectedCandidateRecord[] = [];
    const errors: VerificationErrorRecord[] = [];
    let checkedPairs = 0;
    let budgetCappedPairs = 0;
    let filteredLowConfidence = 0;
    let rejectedByCritic = 0;
    let schemaRepairRetries = 0;
    let snippetRepairRetries = 0;
    let secretsRedacted = 0;
    let tokenUsage = createEmptyTokenUsage();

    const fileCache = new Map<string, Promise<string>>();
    const getFileContent = (pair: CandidatePair): Promise<string> => {
      let cached = fileCache.get(pair.absolutePath);
      if (!cached) {
        cached = this.fileContentResolver(pair);
        fileCache.set(pair.absolutePath, cached);
      }
      return cached;
    };

    const isAgentic = mode === "agentic" || mode === "deep";
    const isDeep = mode === "deep";
    let nextIdx = 0;

    const worker = async (): Promise<void> => {
      while (true) {
        const idx = nextIdx;
        if (idx >= pairsToCheck.length) {
          return;
        }
        nextIdx += 1;
        const pair = pairsToCheck[idx]!;

        try {
          const cacheKey = cachePath ? computePairCacheKey(pair, mode) : "";
          const cachedOutcome = cacheKey ? checkpointCache[cacheKey] : undefined;

          // Token circuit breaker: only blocks new uncached LLM dispatches (never cached replays)
          if (!cachedOutcome && maxTokens !== undefined && tokenUsage.totalTokens >= maxTokens) {
            budgetCappedPairs += 1;
            continue;
          }

          checkedPairs += 1;
          const outcome =
            cachedOutcome ??
            (await runAgenticVerification(pair, {
              llmClient: this.llmClient,
              confidenceThreshold: this.confidenceThreshold,
              getFileContent,
              maxSchemaRepairs: isAgentic ? 1 : 0,
              enableCritic: isAgentic,
              enableDeepInvestigator: isDeep,
              ...(deepMaxSteps !== undefined ? { deepMaxSteps } : {}),
              ...(deepContext ? { deepContext } : {}),
              enableSnippetRepair: isAgentic,
            }));

          if (cacheKey && !cachedOutcome) {
            checkpointCache[cacheKey] = outcome;
            cacheDirty = true;
          }

          schemaRepairRetries += outcome.schemaRepairRetries;
          snippetRepairRetries += outcome.snippetRepairRetries;
          secretsRedacted += outcome.secretsRedacted ?? 0;
          if (!cachedOutcome && outcome.tokenUsage) {
            tokenUsage = addTokenUsage(tokenUsage, outcome.tokenUsage);
          }

          if (outcome.status === "CONFIRMED" && outcome.finding) {
            findings.push(outcome.finding);
          } else if (outcome.status === "REJECTED_BY_CRITIC") {
            rejectedByCritic += 1;
            if (outcome.rejected) {
              rejectedCandidates.push(outcome.rejected);
            }
          } else if (outcome.status === "FILTERED_LOW_CONFIDENCE") {
            filteredLowConfidence += 1;
            if (outcome.rejected) {
              rejectedCandidates.push(outcome.rejected);
            }
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          errors.push({
            pairId: pair.id,
            filePath: pair.filePath,
            message,
          });
        }
      }
    };

    const workerCount = Math.min(concurrency, pairsToCheck.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    if (cacheDirty) {
      await saveCheckpointCache(cachePath, checkpointCache);
    }

    findings.sort((a, b) => {
      const sevDiff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
      if (sevDiff !== 0) {
        return sevDiff;
      }
      if (a.filePath !== b.filePath) {
        return a.filePath < b.filePath ? -1 : 1;
      }
      if (a.symbolStartLine !== b.symbolStartLine) {
        return a.symbolStartLine - b.symbolStartLine;
      }
      return a.pairId < b.pairId ? -1 : a.pairId > b.pairId ? 1 : 0;
    });

    rejectedCandidates.sort((a, b) =>
      a.filePath !== b.filePath
        ? a.filePath < b.filePath
          ? -1
          : 1
        : a.symbolStartLine - b.symbolStartLine,
    );

    errors.sort((a, b) => {
      if (a.filePath !== b.filePath) {
        return a.filePath < b.filePath ? -1 : 1;
      }
      return a.pairId < b.pairId ? -1 : a.pairId > b.pairId ? 1 : 0;
    });

    return {
      mode,
      totalCandidatePairs,
      checkedPairs,
      cappedPairs,
      budgetCappedPairs,
      erroredPairs: errors.length,
      filteredLowConfidence,
      rejectedByCritic,
      schemaRepairRetries,
      snippetRepairRetries,
      secretsRedacted,
      tokenUsage,
      confirmedFindings: findings.length,
      findings,
      rejectedCandidates,
      errors,
    };
  }
}
