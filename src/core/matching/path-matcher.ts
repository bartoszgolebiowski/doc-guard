import type {
  ContractFact,
  DocSymbol,
  ExtractionResult,
  MatchType,
  ServerOrigin,
} from "../types.js";

export interface SymbolMatch {
  readonly matchType: MatchType;
  readonly contractFact?: ContractFact;
  readonly relatedFacts?: readonly ContractFact[];
  readonly normalizedPath: string;
}

const GENERIC_PLACEHOLDER_HOSTS = new Set([
  "example.com",
  "api.example.com",
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "api.yourcompany.com",
  "your-domain.com",
  "yourdomain.com",
]);

interface ParsedTarget {
  readonly host?: string;
  readonly isPlaceholderHost: boolean;
  readonly path: string;
}

function normalizePathSlashes(rawPath: string): string {
  const withoutQuery = rawPath.split("?")[0] ?? rawPath;
  const withoutFragment = withoutQuery.split("#")[0] ?? withoutQuery;
  const collapsed = withoutFragment.replace(/\/{2,}/g, "/");
  if (collapsed.length > 1 && collapsed.endsWith("/")) {
    return collapsed.slice(0, -1);
  }
  return collapsed.startsWith("/") ? collapsed : `/${collapsed}`;
}

function parseDocumentedTarget(rawUrlOrPath: string): ParsedTarget | undefined {
  const trimmed = rawUrlOrPath.trim();
  if (!trimmed) {
    return undefined;
  }

  // Handle placeholder prefix like $BASE_URL/v2/customers or <BASE_URL>/customers
  const varPrefixMatch =
    /^(\$[A-Za-z_][A-Za-z0-9_]*|\$\{[^}]+\}|<[^>]+>|\{\{[^}]+\}\})(\/.*)$/.exec(trimmed);
  if (varPrefixMatch?.[2]) {
    return {
      isPlaceholderHost: true,
      path: normalizePathSlashes(varPrefixMatch[2]),
    };
  }

  if (/^https?:\/\//i.test(trimmed)) {
    const hasTemplateInHost = /^https?:\/\/[^/]*(\{|<|\$)/i.test(trimmed);
    const safeUrl = trimmed
      .replace(/\{[^}]+\}/g, "placeholder")
      .replace(/<[^>]+>/g, "placeholder")
      .replace(/\$[A-Za-z_][A-Za-z0-9_]*/g, "placeholder");
    try {
      const parsed = new URL(safeUrl);
      const hostname = parsed.hostname.toLowerCase();
      const host = parsed.host.toLowerCase();
      const isPlaceholder =
        hasTemplateInHost ||
        GENERIC_PLACEHOLDER_HOSTS.has(hostname) ||
        hostname.endsWith(".example.com");

      // Preserve original path portion after host so placeholders stay intact
      const afterScheme = trimmed.replace(/^https?:\/\//i, "");
      const slashIdx = afterScheme.indexOf("/");
      const rawPath = slashIdx >= 0 ? afterScheme.slice(slashIdx) : "/";

      return {
        host: hasTemplateInHost ? undefined : host,
        isPlaceholderHost: isPlaceholder,
        path: normalizePathSlashes(rawPath),
      };
    } catch {
      return undefined;
    }
  }

  if (trimmed.startsWith("/")) {
    return {
      isPlaceholderHost: false,
      path: normalizePathSlashes(trimmed),
    };
  }

  return undefined;
}

function splitSegments(p: string): string[] {
  return p
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function isTemplateParamSegment(segment: string): boolean {
  return segment.startsWith("{") && segment.endsWith("}") && segment.length > 2;
}

function isDocPlaceholderSegment(segment: string): boolean {
  return (
    (segment.startsWith("{") && segment.endsWith("}")) ||
    (segment.startsWith(":") && segment.length > 1) ||
    (segment.startsWith("<") && segment.endsWith(">")) ||
    (segment.startsWith("${") && segment.endsWith("}")) ||
    segment.startsWith("$")
  );
}

function computeSegmentSimilarity(pathA: string, pathB: string): number {
  const segsA = splitSegments(pathA).map((s) => s.toLowerCase());
  const segsB = splitSegments(pathB).map((s) => s.toLowerCase());
  if (segsA.length === 0 || segsB.length === 0) {
    return 0;
  }

  let score = 0;
  const maxLen = Math.max(segsA.length, segsB.length);
  const minLen = Math.min(segsA.length, segsB.length);

  for (let i = 0; i < minLen; i += 1) {
    const a = segsA[i]!;
    const b = segsB[i]!;
    if (a === b) {
      score += 3;
    } else if (isTemplateParamSegment(b) || isDocPlaceholderSegment(a)) {
      score += 1;
    } else if (a.includes(b) || b.includes(a)) {
      score += 1.5;
    }
  }

  // Penalize large length differences
  score -= (maxLen - minLen) * 0.5;
  return score;
}

function collectAllServers(extraction: ExtractionResult): ServerOrigin[] {
  const seen = new Set<string>();
  const all: ServerOrigin[] = [];
  const add = (s: ServerOrigin): void => {
    const key = `${s.host ?? ""}::${s.basePath}`;
    if (!seen.has(key)) {
      seen.add(key);
      all.push(s);
    }
  };
  for (const s of extraction.servers) {
    add(s);
  }
  for (const f of extraction.facts) {
    for (const s of f.servers) {
      add(s);
    }
  }
  return all;
}

function stripBasePathPrefix(docPath: string, basePath: string): string | undefined {
  if (!basePath) {
    return undefined;
  }
  if (docPath === basePath) {
    return "/";
  }
  if (docPath.startsWith(`${basePath}/`)) {
    return docPath.slice(basePath.length);
  }
  return undefined;
}

export interface CompiledContractIndex {
  readonly extraction: ExtractionResult;
  readonly allServers: readonly ServerOrigin[];
  readonly concreteSpecHosts: ReadonlySet<string>;
  readonly ownedNamespaces: ReadonlySet<string>;
  readonly factsByPath: ReadonlyMap<string, readonly ContractFact[]>;
  readonly templatesBySegCount: ReadonlyMap<
    number,
    readonly { template: string; segs: readonly string[] }[]
  >;
}

const VERSION_SEGMENT_RE = /^(?:v\d+(?:\.\d+)*|\d+(?:\.\d+)+|[1-9])$/i;

/**
 * Extracts the non-empty API namespace prefix preceding a version segment
 * (e.g. "/rest/api/3/issue" -> "/rest/api", "/rest/webhooks/1.0/webhook" -> "/rest/webhooks").
 * Returns undefined for root-versioned paths like "/v2/customers" or unversioned paths.
 */
function extractApiNamespaceBeforeVersion(pathname: string): string | undefined {
  const segs = splitSegments(pathname).map((s) => s.toLowerCase());
  const limit = Math.min(segs.length, 4);
  for (let i = 1; i < limit; i += 1) {
    if (VERSION_SEGMENT_RE.test(segs[i]!)) {
      return `/${segs.slice(0, i).join("/")}`;
    }
  }
  return undefined;
}

export function compileContractIndex(extraction: ExtractionResult): CompiledContractIndex {
  const allServers = collectAllServers(extraction);
  const concreteSpecHosts = new Set(
    allServers.filter((s) => !s.isPlaceholderHost && s.host).map((s) => s.host!.toLowerCase()),
  );

  const factsByPath = new Map<string, ContractFact[]>();
  const ownedNamespaces = new Set<string>();

  for (const s of allServers) {
    if (s.basePath) {
      const ns = extractApiNamespaceBeforeVersion(s.basePath);
      if (ns) ownedNamespaces.add(ns);
    }
  }

  for (const fact of extraction.facts) {
    if (fact.isWebhook) {
      continue;
    }
    const ns = extractApiNamespaceBeforeVersion(fact.pathTemplate);
    if (ns) ownedNamespaces.add(ns);
    const existing = factsByPath.get(fact.pathTemplate);
    if (existing) {
      existing.push(fact);
    } else {
      factsByPath.set(fact.pathTemplate, [fact]);
    }
  }

  const templatesBySegCount = new Map<number, { template: string; segs: readonly string[] }[]>();
  for (const template of factsByPath.keys()) {
    const segs = splitSegments(template);
    const bucket = templatesBySegCount.get(segs.length);
    if (bucket) {
      bucket.push({ template, segs });
    } else {
      templatesBySegCount.set(segs.length, [{ template, segs }]);
    }
  }

  return {
    extraction,
    allServers,
    concreteSpecHosts,
    ownedNamespaces,
    factsByPath,
    templatesBySegCount,
  };
}

function scorePreSplitMatch(docSegs: readonly string[], tplSegs: readonly string[]): number {
  let score = 0;
  for (let i = 0; i < tplSegs.length; i += 1) {
    const docSeg = docSegs[i]!;
    const tplSeg = tplSegs[i]!;

    if (isTemplateParamSegment(tplSeg)) {
      if (!docSeg) {
        return -1;
      }
      score += 1;
    } else if (docSeg.toLowerCase() === tplSeg.toLowerCase()) {
      score += 3;
    } else if (isDocPlaceholderSegment(docSeg)) {
      return -1;
    } else {
      return -1;
    }
  }
  return score;
}

export function matchSymbolWithIndex(
  symbol: DocSymbol,
  compiled: CompiledContractIndex,
): SymbolMatch[] {
  if (!symbol.rawUrlOrPath) {
    return [];
  }

  const parsed = parseDocumentedTarget(symbol.rawUrlOrPath);
  if (!parsed) {
    return [];
  }

  const {
    extraction,
    allServers,
    concreteSpecHosts,
    ownedNamespaces,
    factsByPath,
    templatesBySegCount,
  } = compiled;

  // External-host filter
  let explicitSpecHostMatch = false;
  if (parsed.host && !parsed.isPlaceholderHost && concreteSpecHosts.size > 0) {
    if (!concreteSpecHosts.has(parsed.host)) {
      return [];
    }
    explicitSpecHostMatch = true;
  }

  // Build candidate normalized paths (with matching server basePath stripped, plus raw path)
  const candidatePaths = new Set<string>();
  let matchedNonEmptyBasePath = false;

  for (const server of allServers) {
    if (server.basePath) {
      const stripped = stripBasePathPrefix(parsed.path, server.basePath);
      if (stripped !== undefined) {
        candidatePaths.add(stripped);
        matchedNonEmptyBasePath = true;
      }
    }
  }
  candidatePaths.add(parsed.path);

  // Specificity-ranked matching across only same-length OpenAPI path templates
  let bestScore = -1;
  let bestTemplates: { template: string; normalizedPath: string }[] = [];

  for (const candidatePath of candidatePaths) {
    const docSegs = splitSegments(candidatePath);
    const bucket = templatesBySegCount.get(docSegs.length);
    if (!bucket) {
      continue;
    }
    for (const { template, segs } of bucket) {
      const score = scorePreSplitMatch(docSegs, segs);
      if (score < 0) {
        continue;
      }
      if (score > bestScore) {
        bestScore = score;
        bestTemplates = [{ template, normalizedPath: candidatePath }];
      } else if (score === bestScore && !bestTemplates.some((item) => item.template === template)) {
        bestTemplates.push({ template, normalizedPath: candidatePath });
      }
    }
  }

  if (bestTemplates.length > 0) {
    const results: SymbolMatch[] = [];
    for (const { template, normalizedPath } of bestTemplates) {
      const opsOnPath = factsByPath.get(template) ?? [];
      if (symbol.method) {
        const exactOp = opsOnPath.find((op) => op.method === symbol.method);
        if (exactOp) {
          results.push({
            matchType: "EXACT_METHOD_AND_PATH",
            contractFact: exactOp,
            normalizedPath,
          });
        } else {
          // Include sibling sub-paths supporting the documented HTTP method (e.g. PUT /webhook/refresh for PUT /webhook)
          const siblingPrefix = `${template.replace(/\/+$/, "")}/`;
          const siblingMethodMatches: ContractFact[] = [];
          for (const [otherPath, otherOps] of factsByPath.entries()) {
            if (otherPath.startsWith(siblingPrefix)) {
              for (const op of otherOps) {
                if (op.method === symbol.method && siblingMethodMatches.length < 3) {
                  siblingMethodMatches.push(op);
                }
              }
            }
          }
          results.push({
            matchType: "PATH_MATCH_METHOD_MISMATCH",
            relatedFacts: [...opsOnPath, ...siblingMethodMatches],
            normalizedPath,
          });
        }
      } else if (opsOnPath.length <= 2) {
        for (const op of opsOnPath) {
          results.push({
            matchType: "PATH_ONLY_MATCH",
            contractFact: op,
            normalizedPath,
          });
        }
      }
    }
    return results;
  }

  // Zero OpenAPI paths matched -> check UNMATCHED_SPEC_ORIGIN_PATH eligibility
  const hasExplicitHttpSignal =
    symbol.method !== undefined ||
    symbol.kind === "CURL" ||
    symbol.kind === "RAW_HTTP" ||
    symbol.kind === "HTTP_CLIENT";

  const isSpecOriginPath =
    parsed.path !== "/" &&
    ((explicitSpecHostMatch && (hasExplicitHttpSignal || matchedNonEmptyBasePath)) ||
      (matchedNonEmptyBasePath && hasExplicitHttpSignal));

  // Namespace scope guard: when the spec owns explicit versioned API namespace(s)
  // (e.g. "/rest/api") and an unmatched URL targets a DIFFERENT sibling namespace
  // (e.g. "/rest/webhooks/1.0/..."), skip it deterministically (0 AI calls).
  const docNamespace = extractApiNamespaceBeforeVersion(parsed.path);
  const withinOwnedNamespace =
    ownedNamespaces.size === 0 || !docNamespace || ownedNamespaces.has(docNamespace);

  if (isSpecOriginPath && withinOwnedNamespace && extraction.facts.length > 0) {
    const primaryNormalized = Array.from(candidatePaths)[0] ?? parsed.path;
    const rankedClosest = [...extraction.facts]
      .map((fact) => ({
        fact,
        sim: computeSegmentSimilarity(primaryNormalized, fact.pathTemplate),
      }))
      .sort((a, b) => {
        if (b.sim !== a.sim) {
          return b.sim - a.sim;
        }
        return a.fact.operationKey < b.fact.operationKey
          ? -1
          : a.fact.operationKey > b.fact.operationKey
            ? 1
            : 0;
      })
      .slice(0, 5)
      .map((item) => item.fact);

    return [
      {
        matchType: "UNMATCHED_SPEC_ORIGIN_PATH",
        relatedFacts: rankedClosest,
        normalizedPath: primaryNormalized,
      },
    ];
  }

  return [];
}

export function matchSymbolToContracts(
  symbol: DocSymbol,
  extraction: ExtractionResult,
): SymbolMatch[] {
  return matchSymbolWithIndex(symbol, compileContractIndex(extraction));
}
