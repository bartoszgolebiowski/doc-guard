# Programmatic Core API Reference

DocGuard's domain engine (`src/core/`) has **zero CLI I/O dependencies** and can be imported directly into Node.js/TypeScript scripts, custom CI pipelines, or GitHub Actions.

## Package Exports

```ts
import {
  extractContractFacts,
  buildDocIndex,
  buildCandidatePairs,
  DriftVerifier,
  OpenAiCompatibleLlmClient,
  validateMinimalDiff,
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
  - `mode`: `"agentic"` | `"single-pass"`
  - `confidenceThreshold`: default `0.85`
  - `cachePath`: optional JSON checkpoint file for resume support
- `verifyPairs(pairs, options?)`: returns `Promise<VerificationSummary>` containing `findings`, `rejectedCandidates`, `errors`, and pipeline metrics (`rejectedByCritic`, `schemaRepairRetries`, `snippetRepairRetries`).

### Custom `LlmClient` Adapter
Swap in any LLM SDK (e.g., Vercel AI SDK, AWS Bedrock, Anthropic, or a deterministic test mock) by implementing a single method:

```ts
export interface LlmClient {
  verify(prompt: { systemPrompt: string; userPrompt: string }): Promise<string>;
}
```

### `validateMinimalDiff(originalSnippet, replacementSnippet, fullFileContent)`
Standalone `VERF-04` safety check verifying exact-once occurrence in `fullFileContent` and guarding against deleted Markdown headings, code fences, or multi-line blocks.
