::: info Snapshot Documentation (v1.0.0)
You are viewing the archived documentation snapshot for **v1.0.0**. [Switch to the latest documentation →](/)
:::
# Programmatic Core API Reference

DocGuard's domain engine (`src/core/`) has **zero CLI I/O dependencies** and can be imported directly into Node.js/TypeScript scripts, custom CI pipelines, or GitHub Actions.

## Package Exports

```ts
import {
  extractContractFacts,
  diffContractFacts,
  filterCandidatePairsByDiff,
  buildSpecProseCandidatePairs,
  buildDocIndex,
  buildCandidatePairs,
  DriftVerifier,
  OpenAiCompatibleLlmClient,
  validateMinimalDiff,
  redactSecrets,
  SpecLoadError,
  type LlmClient,
  type CandidatePair,
  type VerificationSummary,
} from "docguard";
```

---

## End-to-End Pipeline Example

```ts
import {
  extractContractFacts,
  buildDocIndex,
  buildCandidatePairs,
  DriftVerifier,
  OpenAiCompatibleLlmClient,
} from "docguard";

// 1. Deterministic OpenAPI 3.0/3.1 extraction (0 AI calls)
const extraction = await extractContractFacts("./openapi.yaml");

// 2. Zero-config doc discovery & symbol indexing (0 AI calls)
const docIndex = await buildDocIndex("../docs-repo/docs", {
  exclude: ["v1/**", "api-reference/**"],
});

// 3. Specificity-ranked candidate pairing with ±30-line excerpts (0 AI calls)
const pairs = buildCandidatePairs(extraction, docIndex);

// 4. Agentic semantic verification (Detective -> Critic -> Self-Healing Diff)
const llmClient = new OpenAiCompatibleLlmClient({
  apiKey: process.env.DOCGUARD_API_KEY!,
  baseUrl: process.env.DOCGUARD_BASE_URL,
  model: process.env.DOCGUARD_MODEL,
  fallbackModel: process.env.DOCGUARD_FALLBACK_MODEL,
});

const verifier = new DriftVerifier(llmClient, {
  mode: "agentic",
  confidenceThreshold: 0.85,
  cachePath: ".audit-cache/checkpoint.json",
});

const summary = await verifier.verifyPairs(pairs, {
  maxChecks: 25,
  concurrency: 5,
});

console.log(`Confirmed findings: ${summary.confirmedFindings}`);
for (const finding of summary.findings) {
  console.log(`[${finding.severity}] ${finding.filePath}:L${finding.symbolStartLine} — ${finding.explanation}`);
}
```

---

## Key Core Functions & Interfaces

### `extractContractFacts(specPath: string): Promise<ExtractionResult>`
Loads, validates, resolves `$ref`s (cycle-bounded, SSRF-blocked), flattens `allOf`, and returns `{ specVersion, servers, facts, warnings }`. Throws typed `SpecLoadError` (`FILE_NOT_FOUND`, `PARSE_ERROR`, `UNSUPPORTED_VERSION`, `INVALID_SPEC`) on invalid or Swagger 2.0 specs.

### `buildDocIndex(docsRoot: string, options?: { exclude?: string[]; maxFileBytes?: number }): Promise<DocIndex>`
Recursively scans `.md`, `.mdx`, `llms.txt`, and `llms-full.txt`, returning `{ docsRoot, filesScanned, filesSkippedOversized, files, totalSymbols }`.

### `buildCandidatePairs(extraction: ExtractionResult, docIndex: DocIndex, options?: { contextLines?: number; coalesceDistance?: number }): CandidatePair[]`
Matches `DocSymbol` occurrences to `ContractFact` operations using pre-compiled segment-count indexing, coalesces nearby hits, and returns deterministically priority-ranked `CandidatePair[]` with verbatim `±30`-line excerpts.

### `DriftVerifier`
- `new DriftVerifier(llmClient, options?)`
  - `mode`: `"agentic"` | `"deep"` | `"single-pass"`
  - `confidenceThreshold`: default `0.85`
  - `deepMaxSteps`: max tool-calling steps in `"deep"` mode (default `5`)
  - `deepContext`: `{ extraction, docIndex }` for `"deep"` mode read-only tools
  - `cachePath`: optional JSON checkpoint file for resume support
- `verifyPairs(pairs, options?)`: accepts `{ maxChecks?, maxTokens?, concurrency?, mode?, deepMaxSteps?, deepContext?, cachePath? }` and returns `Promise<VerificationSummary>` containing `findings`, `rejectedCandidates`, `errors`, `tokenUsage`, `secretsRedacted`, `budgetCappedPairs`, and pipeline metrics (`rejectedByCritic`, `schemaRepairRetries`, `snippetRepairRetries`, `deepToolCalls`).

### `diffContractFacts(base, head)` & `filterCandidatePairsByDiff(pairs, diff)`
Computes deterministic operation-level changes between two `ExtractionResult`s and filters `CandidatePair[]` to only operations affected by the diff (0 changed operations = 0 AI calls).

### `buildSpecProseCandidatePairs(specPath, extraction)`
Extracts OpenAPI internal `description` and `example` prose blocks to verify whether a spec's own prose contradicts its schema constraints.

### `redactSecrets(text)`
Deterministically redacts live-looking API keys, GitHub tokens, AWS keys, JWTs, and high-entropy Bearer tokens into `[REDACTED_BY_DOCGUARD]` while preserving standard documentation placeholders.

### Custom `LlmClient` Adapter
Swap in any LLM SDK (e.g., Vercel AI SDK, AWS Bedrock, Anthropic, or a deterministic test mock) by implementing `verify` (and optionally `verifyWithUsage` / `chatWithTools` for token telemetry and `"deep"` mode):

```ts
export interface LlmClient {
  verify(prompt: { systemPrompt: string; userPrompt: string }): Promise<string>;
  verifyWithUsage?(prompt: { systemPrompt: string; userPrompt: string }): Promise<LlmCallResult>;
  chatWithTools?(messages: readonly ChatMessage[], tools: readonly ToolDefinition[], toolChoice?: unknown): Promise<LlmToolTurnResult>;
}
```

### `validateMinimalDiff(originalSnippet, replacementSnippet, fullFileContent)`
Standalone `VERF-04` safety check verifying exact-once occurrence in `fullFileContent` and guarding against deleted Markdown headings, code fences, or multi-line blocks.
