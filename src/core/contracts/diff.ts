import type {
  CandidatePair,
  ContractFact,
  ContractParam,
  ContractRequestBody,
  ContractResponse,
  ContractSchemaNode,
  ExtractionResult,
  HttpMethod,
} from "../types.js";

export type ContractChangeKind =
  | "ENDPOINT_REMOVED"
  | "ENDPOINT_ADDED"
  | "PARAM_CHANGED"
  | "SCHEMA_FIELD_MODIFIED"
  | "RESPONSE_CODE_CHANGED"
  | "AUTH_CHANGED"
  | "DEPRECATED";

export type ContractChangeImpact = "BREAKING" | "NON_BREAKING";

export interface ContractChange {
  readonly operationKey: string;
  readonly method: HttpMethod;
  readonly pathTemplate: string;
  readonly kind: ContractChangeKind;
  readonly impact: ContractChangeImpact;
  readonly summary: string;
}

export interface ContractDiffResult {
  readonly changes: readonly ContractChange[];
  readonly changedOperationKeys: readonly string[];
  readonly removedOperationKeys: readonly string[];
  readonly addedOperationKeys: readonly string[];
  readonly breakingCount: number;
  readonly nonBreakingCount: number;
  readonly hasContractChanges: boolean;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys
    .filter((k) => record[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${stableStringify(record[k])}`)
    .join(",")}}`;
}

function isSchemaChangeBreaking(
  baseSchema: ContractSchemaNode | undefined,
  headSchema: ContractSchemaNode | undefined,
): boolean {
  if (!baseSchema && !headSchema) return false;
  if (!baseSchema || !headSchema) return true;

  // Type changed or nullability removed
  if (stableStringify(baseSchema.types) !== stableStringify(headSchema.types)) return true;
  if (baseSchema.nullable && !headSchema.nullable) return true;

  // New required fields added in head
  const baseReq = new Set(baseSchema.required ?? []);
  for (const req of headSchema.required ?? []) {
    if (!baseReq.has(req)) return true;
  }

  // Enum values removed
  if (baseSchema.enum && headSchema.enum) {
    const headEnums = new Set(headSchema.enum.map((v) => stableStringify(v)));
    for (const v of baseSchema.enum) {
      if (!headEnums.has(stableStringify(v))) return true;
    }
  } else if (!baseSchema.enum && headSchema.enum) {
    return true;
  }

  // Existing properties removed or breakingly modified
  const baseProps = baseSchema.properties ?? {};
  const headProps = headSchema.properties ?? {};
  for (const [propName, baseProp] of Object.entries(baseProps)) {
    const headProp = headProps[propName];
    if (!headProp || isSchemaChangeBreaking(baseProp, headProp)) {
      return true;
    }
  }

  // Array items breakingly modified
  if (baseSchema.items && isSchemaChangeBreaking(baseSchema.items, headSchema.items)) {
    return true;
  }

  return false;
}

function sortedMapEntries<T>(map: Map<string, T>): [string, T][] {
  return [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

function diffParams(base: ContractFact, head: ContractFact): ContractChange | undefined {
  const mapParams = (params: readonly ContractParam[]) =>
    new Map(params.map((p) => [`${p.in}:${p.name}`, p]));

  const baseMap = mapParams(base.parameters);
  const headMap = mapParams(head.parameters);

  if (stableStringify(sortedMapEntries(baseMap)) === stableStringify(sortedMapEntries(headMap))) {
    return undefined;
  }

  let breaking = false;
  const notes: string[] = [];

  for (const [key, bp] of baseMap.entries()) {
    const hp = headMap.get(key);
    if (!hp) {
      breaking = true;
      notes.push(`removed ${bp.in} param "${bp.name}"`);
    } else if (!bp.required && hp.required) {
      breaking = true;
      notes.push(`made ${bp.in} param "${bp.name}" required`);
    } else if (stableStringify(bp.schema) !== stableStringify(hp.schema)) {
      if (isSchemaChangeBreaking(bp.schema, hp.schema)) breaking = true;
      notes.push(`modified ${bp.in} param "${bp.name}" schema`);
    } else if (bp.deprecated !== hp.deprecated) {
      notes.push(`${hp.deprecated ? "deprecated" : "un-deprecated"} ${bp.in} param "${bp.name}"`);
    }
  }

  for (const [key, hp] of headMap.entries()) {
    if (!baseMap.has(key)) {
      if (hp.required) breaking = true;
      notes.push(`added ${hp.required ? "required" : "optional"} ${hp.in} param "${hp.name}"`);
    }
  }

  return {
    operationKey: head.operationKey,
    method: head.method,
    pathTemplate: head.pathTemplate,
    kind: "PARAM_CHANGED",
    impact: breaking ? "BREAKING" : "NON_BREAKING",
    summary: notes.slice(0, 3).join("; ") || "Parameters changed",
  };
}

function diffRequestBodies(base: ContractFact, head: ContractFact): ContractChange | undefined {
  const mapBodies = (bodies: readonly ContractRequestBody[]) =>
    new Map(bodies.map((b) => [b.contentType, b]));

  const baseMap = mapBodies(base.requestBodies);
  const headMap = mapBodies(head.requestBodies);

  if (stableStringify(sortedMapEntries(baseMap)) === stableStringify(sortedMapEntries(headMap))) {
    return undefined;
  }

  let breaking = false;
  const notes: string[] = [];

  for (const [ct, bb] of baseMap.entries()) {
    const hb = headMap.get(ct);
    if (!hb) {
      breaking = true;
      notes.push(`removed request content-type "${ct}"`);
    } else {
      if (!bb.required && hb.required) {
        breaking = true;
        notes.push(`made "${ct}" request body required`);
      }
      if (stableStringify(bb.schema) !== stableStringify(hb.schema)) {
        if (isSchemaChangeBreaking(bb.schema, hb.schema)) breaking = true;
        notes.push(`modified "${ct}" request body schema`);
      }
    }
  }

  for (const [ct, hb] of headMap.entries()) {
    if (!baseMap.has(ct)) {
      if (hb.required) breaking = true;
      notes.push(`added request content-type "${ct}"`);
    }
  }

  return {
    operationKey: head.operationKey,
    method: head.method,
    pathTemplate: head.pathTemplate,
    kind: "SCHEMA_FIELD_MODIFIED",
    impact: breaking ? "BREAKING" : "NON_BREAKING",
    summary: notes.slice(0, 3).join("; ") || "Request body schema modified",
  };
}

function diffResponses(base: ContractFact, head: ContractFact): ContractChange[] {
  const mapRes = (res: readonly ContractResponse[]) => new Map(res.map((r) => [r.statusCode, r]));
  const baseMap = mapRes(base.responses);
  const headMap = mapRes(head.responses);

  const changes: ContractChange[] = [];
  let statusBreaking = false;
  const statusNotes: string[] = [];
  let schemaChanged = false;
  let schemaBreaking = false;

  for (const [code, br] of baseMap.entries()) {
    const hr = headMap.get(code);
    if (!hr) {
      if (code.startsWith("2")) statusBreaking = true;
      statusNotes.push(`removed response ${code}`);
    } else if (
      stableStringify(br.schemaByContentType) !== stableStringify(hr.schemaByContentType)
    ) {
      schemaChanged = true;
      for (const [ct, bSchema] of Object.entries(br.schemaByContentType ?? {})) {
        if (isSchemaChangeBreaking(bSchema, hr.schemaByContentType?.[ct])) {
          schemaBreaking = true;
        }
      }
    }
  }

  for (const code of headMap.keys()) {
    if (!baseMap.has(code)) {
      statusNotes.push(`added response ${code}`);
    }
  }

  if (statusNotes.length > 0) {
    changes.push({
      operationKey: head.operationKey,
      method: head.method,
      pathTemplate: head.pathTemplate,
      kind: "RESPONSE_CODE_CHANGED",
      impact: statusBreaking ? "BREAKING" : "NON_BREAKING",
      summary: statusNotes.slice(0, 3).join("; "),
    });
  }

  if (schemaChanged) {
    changes.push({
      operationKey: head.operationKey,
      method: head.method,
      pathTemplate: head.pathTemplate,
      kind: "SCHEMA_FIELD_MODIFIED",
      impact: schemaBreaking ? "BREAKING" : "NON_BREAKING",
      summary: "Response body schema modified",
    });
  }

  return changes;
}

/**
 * Deterministically diffs two extracted OpenAPI specifications (`base` vs `head`).
 * Prose-only changes produce zero ContractChanges (0 AI calls in CI).
 */
export function diffContractFacts(
  base: ExtractionResult,
  head: ExtractionResult,
): ContractDiffResult {
  const baseByKey = new Map(base.facts.map((f) => [f.operationKey, f]));
  const headByKey = new Map(head.facts.map((f) => [f.operationKey, f]));

  const changes: ContractChange[] = [];
  const removedOperationKeys: string[] = [];
  const addedOperationKeys: string[] = [];
  const changedSet = new Set<string>();

  for (const [key, baseFact] of baseByKey.entries()) {
    const headFact = headByKey.get(key);
    if (!headFact) {
      removedOperationKeys.push(key);
      changedSet.add(key);
      changes.push({
        operationKey: key,
        method: baseFact.method,
        pathTemplate: baseFact.pathTemplate,
        kind: "ENDPOINT_REMOVED",
        impact: "BREAKING",
        summary: `Removed endpoint ${key}`,
      });
      continue;
    }

    if (!baseFact.deprecated && headFact.deprecated) {
      changedSet.add(key);
      changes.push({
        operationKey: key,
        method: headFact.method,
        pathTemplate: headFact.pathTemplate,
        kind: "DEPRECATED",
        impact: "NON_BREAKING",
        summary: `Endpoint ${key} marked deprecated`,
      });
    }

    if (stableStringify(baseFact.auth) !== stableStringify(headFact.auth)) {
      changedSet.add(key);
      const authRelaxed = baseFact.auth.length > 0 && headFact.auth.length === 0;
      changes.push({
        operationKey: key,
        method: headFact.method,
        pathTemplate: headFact.pathTemplate,
        kind: "AUTH_CHANGED",
        impact: authRelaxed ? "NON_BREAKING" : "BREAKING",
        summary: authRelaxed
          ? `Authentication requirement removed on ${key}`
          : `Authentication requirements changed on ${key}`,
      });
    }

    const paramChange = diffParams(baseFact, headFact);
    if (paramChange) {
      changedSet.add(key);
      changes.push(paramChange);
    }

    const bodyChange = diffRequestBodies(baseFact, headFact);
    if (bodyChange) {
      changedSet.add(key);
      changes.push(bodyChange);
    }

    const resChanges = diffResponses(baseFact, headFact);
    if (resChanges.length > 0) {
      changedSet.add(key);
      changes.push(...resChanges);
    }
  }

  for (const [key, headFact] of headByKey.entries()) {
    if (!baseByKey.has(key)) {
      addedOperationKeys.push(key);
      changedSet.add(key);
      changes.push({
        operationKey: key,
        method: headFact.method,
        pathTemplate: headFact.pathTemplate,
        kind: "ENDPOINT_ADDED",
        impact: "NON_BREAKING",
        summary: `Added endpoint ${key}`,
      });
    }
  }

  const breakingCount = changes.filter((c) => c.impact === "BREAKING").length;
  const nonBreakingCount = changes.length - breakingCount;

  return {
    changes,
    changedOperationKeys: [...changedSet].sort(),
    removedOperationKeys: removedOperationKeys.sort(),
    addedOperationKeys: addedOperationKeys.sort(),
    breakingCount,
    nonBreakingCount,
    hasContractChanges: changes.length > 0,
  };
}

function buildPathTemplateRegex(pathTemplate: string): RegExp {
  const escaped = pathTemplate.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{[^}]+\}/g, "[^/]+");
  return new RegExp(`(?:^|/)${escaped.replace(/^\/+/, "")}$`, "i");
}

function extractRawPathname(rawUrlOrPath: string | undefined): string | undefined {
  if (!rawUrlOrPath) return undefined;
  const cleaned = rawUrlOrPath.split("?")[0]?.split("#")[0]?.trim();
  if (!cleaned) return undefined;
  try {
    if (/^https?:\/\//i.test(cleaned)) {
      return new URL(cleaned).pathname.replace(/\/+$/, "") || "/";
    }
  } catch {
    // Fall through to raw path
  }
  return cleaned.replace(/\/+$/, "") || "/";
}

/**
 * Scopes CandidatePairs strictly to operations impacted by a ContractDiffResult.
 * Handles both modified/added operations (via operationKey) and removed operations
 * (matching UNMATCHED_SPEC_ORIGIN_PATH / PATH_MATCH_METHOD_MISMATCH against removed path templates).
 */
export function filterCandidatePairsByDiff(
  pairs: readonly CandidatePair[],
  diff: ContractDiffResult,
): readonly CandidatePair[] {
  if (!diff.hasContractChanges) {
    return [];
  }

  const changedKeys = new Set(diff.changedOperationKeys);
  const removedRegexes = diff.changes
    .filter((c) => c.kind === "ENDPOINT_REMOVED")
    .map((c) => buildPathTemplateRegex(c.pathTemplate));

  return pairs.filter((pair) => {
    if (pair.contractFact && changedKeys.has(pair.contractFact.operationKey)) {
      return true;
    }
    if (pair.relatedFacts?.some((f) => changedKeys.has(f.operationKey))) {
      return true;
    }
    if (
      removedRegexes.length > 0 &&
      (pair.matchType === "UNMATCHED_SPEC_ORIGIN_PATH" ||
        pair.matchType === "PATH_MATCH_METHOD_MISMATCH")
    ) {
      const pathname = extractRawPathname(pair.matchedSymbol.rawUrlOrPath);
      if (pathname && removedRegexes.some((re) => re.test(pathname))) {
        return true;
      }
    }
    return false;
  });
}
