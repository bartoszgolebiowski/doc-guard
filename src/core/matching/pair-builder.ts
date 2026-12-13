import type {
  CandidatePair,
  DocFileIndex,
  DocIndex,
  DocSymbol,
  ExtractionResult,
} from "../types.js";
import { compileContractIndex, matchSymbolWithIndex, type SymbolMatch } from "./path-matcher.js";

export interface BuildCandidatePairsOptions {
  readonly contextLines?: number;
  readonly coalesceDistance?: number;
}

interface RawCandidate {
  readonly file: DocFileIndex;
  readonly symbol: DocSymbol;
  readonly match: SymbolMatch;
  readonly groupKey: string;
  readonly priority: number;
  readonly signalRank: number;
}

function getSymbolSignalRank(symbol: DocSymbol): number {
  switch (symbol.kind) {
    case "CURL":
      return 1;
    case "RAW_HTTP":
      return 2;
    case "HTTP_CLIENT":
      return 3;
    case "INLINE_REF":
      return 4;
    case "URL_REF":
      return 5;
    case "JSON_BLOCK":
      return 6;
  }
}

function computePriority(symbol: DocSymbol, match: SymbolMatch): number {
  if (
    match.matchType === "UNMATCHED_SPEC_ORIGIN_PATH" ||
    match.matchType === "PATH_MATCH_METHOD_MISMATCH"
  ) {
    return 1;
  }
  if (match.matchType === "EXACT_METHOD_AND_PATH") {
    if (symbol.inCodeBlock) {
      return 2;
    }
    if (match.contractFact?.deprecated) {
      return 3;
    }
    return 4;
  }
  return 5;
}

function makeGroupKey(filePath: string, match: SymbolMatch): string {
  if (match.contractFact) {
    return `${filePath}::${match.contractFact.operationKey}`;
  }
  return `${filePath}::${match.matchType}::${match.normalizedPath}`;
}

export function buildCandidatePairs(
  extraction: ExtractionResult,
  docIndex: DocIndex,
  options?: BuildCandidatePairsOptions,
): CandidatePair[] {
  const contextLines = options?.contextLines ?? 30;
  const coalesceDistance = options?.coalesceDistance ?? 30;

  const compiledIndex = compileContractIndex(extraction);
  const grouped = new Map<string, RawCandidate[]>();

  for (const file of docIndex.files) {
    for (const symbol of file.symbols) {
      const matches = matchSymbolWithIndex(symbol, compiledIndex);
      for (const match of matches) {
        const groupKey = makeGroupKey(file.relativePath, match);
        const raw: RawCandidate = {
          file,
          symbol,
          match,
          groupKey,
          priority: computePriority(symbol, match),
          signalRank: getSymbolSignalRank(symbol),
        };
        const list = grouped.get(groupKey);
        if (list) {
          list.push(raw);
        } else {
          grouped.set(groupKey, [raw]);
        }
      }
    }
  }

  const pairs: CandidatePair[] = [];

  for (const candidates of grouped.values()) {
    candidates.sort((a, b) => a.symbol.startLine - b.symbol.startLine);

    // Coalesce hits within <= coalesceDistance lines into clusters
    const clusters: RawCandidate[][] = [];
    for (const item of candidates) {
      const lastCluster = clusters[clusters.length - 1];
      if (!lastCluster) {
        clusters.push([item]);
        continue;
      }
      const clusterMaxEnd = Math.max(...lastCluster.map((c) => c.symbol.endLine));
      if (item.symbol.startLine - clusterMaxEnd <= coalesceDistance) {
        lastCluster.push(item);
      } else {
        clusters.push([item]);
      }
    }

    for (const cluster of clusters) {
      // Pick anchor with highest priority (lowest number), then highest signalRank (lowest number), then earliest line
      const anchor = [...cluster].sort((a, b) => {
        if (a.priority !== b.priority) {
          return a.priority - b.priority;
        }
        if (a.signalRank !== b.signalRank) {
          return a.signalRank - b.signalRank;
        }
        return a.symbol.startLine - b.symbol.startLine;
      })[0]!;

      const file = anchor.file;
      const symbolStartLine = anchor.symbol.startLine;
      const symbolEndLine = anchor.symbol.endLine;
      const windowStartLine = Math.max(1, symbolStartLine - contextLines);
      const windowEndLine = Math.min(file.lines.length, symbolEndLine + contextLines);
      const excerpt = file.lines.slice(windowStartLine - 1, windowEndLine).join("\n");

      const targetLabel =
        anchor.match.contractFact?.operationKey ??
        `${anchor.match.matchType}:${anchor.match.normalizedPath}`;
      const id = `${file.relativePath}:${symbolStartLine}-${symbolEndLine}::${targetLabel}`;

      pairs.push({
        id,
        matchType: anchor.match.matchType,
        priority: anchor.priority,
        filePath: file.relativePath,
        absolutePath: file.absolutePath,
        isLlmsTxt: file.isLlmsTxt,
        isAgentContext: file.isAgentContext,
        symbolStartLine,
        symbolEndLine,
        windowStartLine,
        windowEndLine,
        excerpt,
        matchedSymbol: anchor.symbol,
        ...(anchor.match.contractFact ? { contractFact: anchor.match.contractFact } : {}),
        ...(anchor.match.relatedFacts ? { relatedFacts: anchor.match.relatedFacts } : {}),
      });
    }
  }

  pairs.sort((a, b) => {
    if (a.priority !== b.priority) {
      return a.priority - b.priority;
    }
    if (a.filePath !== b.filePath) {
      return a.filePath < b.filePath ? -1 : 1;
    }
    if (a.symbolStartLine !== b.symbolStartLine) {
      return a.symbolStartLine - b.symbolStartLine;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return pairs;
}
