export {
  diffContractFacts,
  filterCandidatePairsByDiff,
  type ContractChange,
  type ContractChangeImpact,
  type ContractChangeKind,
  type ContractDiffResult,
} from "./contracts/diff.js";
export { SpecLoadError, type SpecLoadErrorCode } from "./contracts/errors.js";
export { extractContractFacts } from "./contracts/extractor.js";
export { loadOpenApiSpec, type LoadedOpenApiSpec } from "./contracts/loader.js";
export {
  resolveOpenApiRefs,
  type ResolvedDocumentResult,
  type ResolveRefsOptions,
} from "./contracts/ref-resolver.js";
export { buildSpecProseCandidatePairs } from "./contracts/spec-prose.js";
export {
  DEFAULT_DOC_EXCLUDES,
  MAX_DOC_FILE_BYTES,
  discoverDocFiles,
  isAgentContextPath,
  toPosixPath,
  type DiscoveredDocFile,
  type DiscoverDocsOptions,
  type DiscoverDocsResult,
} from "./docs/discovery.js";
export { buildDocIndex } from "./docs/indexer.js";
export { scanDocContent } from "./docs/scanner.js";
export {
  buildCandidatePairs,
  type BuildCandidatePairsOptions,
} from "./matching/pair-builder.js";
export { matchSymbolToContracts, type SymbolMatch } from "./matching/path-matcher.js";
export {
  parseCriticVerdict,
  runAgenticVerification,
  type AgentWorkflowOutcome,
  type RunAgentWorkflowOptions,
} from "./verifier/agent-workflow.js";
export {
  DEFAULT_DEEP_AGENT_MAX_STEPS,
  runDeepInvestigation,
  type DeepInvestigationContext,
  type DeepInvestigationResult,
  type DeepInvestigationVerdict,
} from "./verifier/deep-agent.js";
export {
  DEFAULT_CONCURRENCY,
  DEFAULT_CONFIDENCE_THRESHOLD,
  DriftVerifier,
  selectBalancedPairs,
  type DriftVerifierOptions,
} from "./verifier/drift-verifier.js";
export {
  DEFAULT_LLM_MAX_RETRIES,
  DEFAULT_LLM_TIMEOUT_MS,
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_OPENAI_MODEL,
  OpenAiCompatibleLlmClient,
  estimateTokenUsage,
  type OpenAiCompatibleClientConfig,
} from "./verifier/llm-client.js";
export {
  validateMinimalDiff,
  type MinimalDiffValidationResult,
} from "./verifier/minimal-diff.js";
export { buildVerificationPrompt } from "./verifier/prompt-builder.js";
export {
  REDACTED_SECRET_MARKER,
  redactSecrets,
  type RedactionResult,
} from "./verifier/redact.js";
export {
  CONTRADICTION_CATEGORIES,
  FINDING_SEVERITIES,
  type AgentTraceStage,
  type AgentTraceStep,
  type ContradictionCategory,
  type CriticDecision,
  type CriticVerdict,
  type FindingSeverity,
  type LlmCallResult,
  type LlmClient,
  type MinimalDiffStatus,
  type RawVerdict,
  type RejectedCandidateRecord,
  type TokenUsage,
  type VerificationErrorRecord,
  type VerificationMode,
  type VerificationPrompt,
  type VerificationSummary,
  type VerifiedFinding,
} from "./verifier/types.js";
export {
  enforceMaxTwoSentences,
  parseAndValidateVerdict,
} from "./verifier/validator.js";
export type * from "./types.js";
