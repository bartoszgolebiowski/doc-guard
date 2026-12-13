export const CONTRADICTION_CATEGORIES = [
  "WRONG_METHOD",
  "REMOVED_OR_RENAMED_PATH",
  "MISSING_REQUIRED_PARAM",
  "RENAMED_OR_REMOVED_FIELD",
  "INCOMPATIBLE_TYPE_OR_ENUM",
  "WRONG_AUTH_SCHEME",
  "WRONG_STATUS_CODE",
  "UNDOCUMENTED_DEPRECATION",
  "CONTRADICTED_CONSTRAINT_OR_DEFAULT",
] as const;

export type ContradictionCategory = (typeof CONTRADICTION_CATEGORIES)[number];

export const FINDING_SEVERITIES = ["HIGH", "MEDIUM", "LOW"] as const;
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];

export type VerificationMode = "agentic" | "deep" | "single-pass";

export type CriticDecision = "APPROVE" | "REJECT" | "REVISE";

export type AgentTraceStage =
  | "DETECTIVE"
  | "SCHEMA_REPAIR"
  | "CRITIC"
  | "DEEP_INVESTIGATOR"
  | "TOOL_CALL"
  | "SNIPPET_REPAIR"
  | "MINIMAL_DIFF_CHECK"
  | "CONFIDENCE_GATE";

export interface AgentTraceStep {
  readonly stage: AgentTraceStage;
  readonly outcome: string;
  readonly detail?: string;
  readonly durationMs?: number;
}

export interface VerificationPrompt {
  readonly systemPrompt: string;
  readonly userPrompt: string;
}

export interface TokenUsage {
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly totalTokens: number;
  readonly llmCalls: number;
  readonly estimated: boolean;
}

export interface LlmCallResult {
  readonly content: string;
  readonly usage: TokenUsage;
}

export interface ToolDefinition {
  readonly type: "function";
  readonly function: {
    readonly name: string;
    readonly description: string;
    readonly parameters: Readonly<Record<string, unknown>>;
  };
}

export interface LlmToolCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: string;
}

export type ChatMessage =
  | { readonly role: "system" | "user"; readonly content: string }
  | {
      readonly role: "assistant";
      readonly content: string | null;
      readonly tool_calls?: readonly {
        readonly id: string;
        readonly type: "function";
        readonly function: { readonly name: string; readonly arguments: string };
      }[];
    }
  | { readonly role: "tool"; readonly tool_call_id: string; readonly content: string };

export interface LlmToolTurnResult {
  readonly content: string | null;
  readonly toolCalls: readonly LlmToolCall[];
  readonly usage: TokenUsage;
}

export interface LlmClient {
  verify(prompt: VerificationPrompt): Promise<string>;
  verifyWithUsage?(prompt: VerificationPrompt): Promise<LlmCallResult>;
  chatWithTools?(
    messages: readonly ChatMessage[],
    tools: readonly ToolDefinition[],
    toolChoice?:
      | "auto"
      | "required"
      | { readonly type: "function"; readonly function: { readonly name: string } },
  ): Promise<LlmToolTurnResult>;
}

export interface RawVerdict {
  readonly is_contradiction: boolean;
  readonly category: ContradictionCategory | null;
  readonly severity: FindingSeverity | null;
  readonly confidence: number;
  readonly contract_citation: string;
  readonly explanation: string;
  readonly original_snippet: string | null;
  readonly replacement_snippet: string | null;
}

export interface CriticVerdict {
  readonly decision: CriticDecision;
  readonly adjusted_confidence: number;
  readonly critique_notes: string;
  readonly revised_category?: ContradictionCategory | null;
  readonly revised_severity?: FindingSeverity | null;
  readonly revised_explanation?: string | null;
  readonly revised_original_snippet?: string | null;
  readonly revised_replacement_snippet?: string | null;
  readonly omit_diff?: boolean;
}

export type MinimalDiffStatus = "VALID" | "FALLBACK_EXPLANATION_ONLY" | "NOT_PROVIDED";

export interface VerifiedFinding {
  readonly pairId: string;
  readonly filePath: string;
  readonly absolutePath: string;
  readonly isLlmsTxt: boolean;
  readonly isAgentContext?: boolean;
  readonly symbolStartLine: number;
  readonly symbolEndLine: number;
  readonly windowStartLine: number;
  readonly windowEndLine: number;
  readonly category: ContradictionCategory;
  readonly severity: FindingSeverity;
  readonly confidence: number;
  readonly contractCitation: string;
  readonly explanation: string;
  readonly diffStatus: MinimalDiffStatus;
  readonly diffFallbackReason?: string;
  readonly originalSnippet?: string;
  readonly replacementSnippet?: string;
  readonly excerpt?: string;
  readonly criticNotes?: string;
  readonly agentTrace?: readonly AgentTraceStep[];
}

export interface RejectedCandidateRecord {
  readonly pairId: string;
  readonly filePath: string;
  readonly symbolStartLine: number;
  readonly symbolEndLine: number;
  readonly reason: "CRITIC_REJECTED" | "LOW_CONFIDENCE";
  readonly category?: ContradictionCategory;
  readonly confidence?: number;
  readonly critiqueNotes?: string;
  readonly agentTrace: readonly AgentTraceStep[];
}

export interface VerificationErrorRecord {
  readonly pairId: string;
  readonly filePath: string;
  readonly message: string;
  readonly agentTrace?: readonly AgentTraceStep[];
}

export interface VerificationSummary {
  readonly mode: VerificationMode;
  readonly totalCandidatePairs: number;
  readonly checkedPairs: number;
  readonly cappedPairs: number;
  readonly budgetCappedPairs: number;
  readonly erroredPairs: number;
  readonly filteredLowConfidence: number;
  readonly rejectedByCritic: number;
  readonly schemaRepairRetries: number;
  readonly snippetRepairRetries: number;
  readonly secretsRedacted: number;
  readonly tokenUsage: TokenUsage;
  readonly confirmedFindings: number;
  readonly findings: readonly VerifiedFinding[];
  readonly rejectedCandidates: readonly RejectedCandidateRecord[];
  readonly errors: readonly VerificationErrorRecord[];
}
