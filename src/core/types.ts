export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";

export interface ServerOrigin {
  readonly rawUrl: string;
  readonly host?: string;
  readonly basePath: string;
  readonly isPlaceholderHost: boolean;
}

export interface ContractSchemaNode {
  readonly types: readonly string[];
  readonly nullable: boolean;
  readonly required?: readonly string[];
  readonly properties?: Readonly<Record<string, ContractSchemaNode>>;
  readonly items?: ContractSchemaNode;
  readonly enum?: readonly unknown[];
  readonly default?: unknown;
  readonly format?: string;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly pattern?: string;
  readonly deprecated?: boolean;
  readonly oneOf?: readonly ContractSchemaNode[];
  readonly anyOf?: readonly ContractSchemaNode[];
  readonly circularRef?: string;
}

export type ParameterLocation = "path" | "query" | "header" | "cookie";

export interface ContractParam {
  readonly name: string;
  readonly in: ParameterLocation;
  readonly required: boolean;
  readonly deprecated: boolean;
  readonly schema?: ContractSchemaNode;
}

export interface ContractAuthRequirement {
  readonly schemeName: string;
  readonly type: string;
  readonly location?: "header" | "query" | "cookie";
  readonly headerOrParamName?: string;
  readonly httpScheme?: string;
  readonly scopes?: readonly string[];
}

export interface ContractRequestBody {
  readonly contentType: string;
  readonly required: boolean;
  readonly schema?: ContractSchemaNode;
}

export interface ContractResponse {
  readonly statusCode: string;
  readonly contentTypes: readonly string[];
  readonly schemaByContentType?: Readonly<Record<string, ContractSchemaNode>>;
}

export interface ContractFact {
  readonly operationKey: string;
  readonly method: HttpMethod;
  readonly pathTemplate: string;
  readonly isWebhook?: boolean;
  readonly operationId?: string;
  readonly servers: readonly ServerOrigin[];
  readonly deprecated: boolean;
  readonly auth: readonly (readonly ContractAuthRequirement[])[];
  readonly parameters: readonly ContractParam[];
  readonly requestBodies: readonly ContractRequestBody[];
  readonly responses: readonly ContractResponse[];
}

export type ExtractionWarningCode =
  | "UNRESOLVED_REF"
  | "BLOCKED_REMOTE_REF"
  | "BLOCKED_PATH_TRAVERSAL_REF"
  | "CIRCULAR_REF"
  | "UNSUPPORTED_SCHEMA";

export interface ExtractionWarning {
  readonly code: ExtractionWarningCode;
  readonly pointer: string;
  readonly message: string;
}

export interface ExtractionResult {
  readonly specVersion: string;
  readonly servers: readonly ServerOrigin[];
  readonly facts: readonly ContractFact[];
  readonly warnings: readonly ExtractionWarning[];
}

export type DocSymbolKind =
  "CURL" | "RAW_HTTP" | "HTTP_CLIENT" | "INLINE_REF" | "URL_REF" | "JSON_BLOCK";

export interface DocSymbol {
  readonly kind: DocSymbolKind;
  readonly filePath: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly method?: HttpMethod;
  readonly rawUrlOrPath?: string;
  readonly jsonKeys?: readonly string[];
  readonly rawSnippet: string;
  readonly inCodeBlock: boolean;
  readonly codeBlockLang?: string;
}

export interface DocFileIndex {
  readonly relativePath: string;
  readonly absolutePath: string;
  readonly isLlmsTxt: boolean;
  readonly isAgentContext: boolean;
  readonly suppressedSymbols: number;
  readonly lines: readonly string[];
  readonly symbols: readonly DocSymbol[];
}

export interface DocIndex {
  readonly docsRoot: string;
  readonly filesScanned: number;
  readonly filesSkippedOversized: number;
  readonly files: readonly DocFileIndex[];
  readonly totalSymbols: number;
  readonly totalSuppressedSymbols: number;
}

export type MatchType =
  | "EXACT_METHOD_AND_PATH"
  | "PATH_MATCH_METHOD_MISMATCH"
  | "PATH_ONLY_MATCH"
  | "UNMATCHED_SPEC_ORIGIN_PATH";

export interface CandidatePair {
  readonly id: string;
  readonly matchType: MatchType;
  readonly priority: number;
  readonly filePath: string;
  readonly absolutePath: string;
  readonly isLlmsTxt: boolean;
  readonly isAgentContext?: boolean;
  readonly symbolStartLine: number;
  readonly symbolEndLine: number;
  readonly windowStartLine: number;
  readonly windowEndLine: number;
  readonly excerpt: string;
  readonly matchedSymbol: DocSymbol;
  readonly contractFact?: ContractFact;
  readonly relatedFacts?: readonly ContractFact[];
}
