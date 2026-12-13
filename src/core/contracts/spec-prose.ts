import { readFile } from "node:fs/promises";
import path from "node:path";
import type { CandidatePair, ContractFact, ExtractionResult } from "../types.js";
import { loadOpenApiSpec } from "./loader.js";
import { resolveOpenApiRefs } from "./ref-resolver.js";

const MAX_PROSE_EXCERPT_CHARS = 3500;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function collectExamples(mediaContainer: unknown): string[] {
  if (!isRecord(mediaContainer)) return [];
  const out: string[] = [];
  for (const [ct, mediaObj] of Object.entries(mediaContainer)) {
    if (!isRecord(mediaObj)) continue;
    if (mediaObj["example"] !== undefined) {
      out.push(`Example (${ct}): ${JSON.stringify(mediaObj["example"])}`);
    }
    if (isRecord(mediaObj["examples"])) {
      for (const [exName, exObj] of Object.entries(mediaObj["examples"])) {
        if (isRecord(exObj) && exObj["value"] !== undefined) {
          out.push(`Example "${exName}" (${ct}): ${JSON.stringify(exObj["value"])}`);
        }
      }
    }
  }
  return out;
}

function extractOperationProseAndExamples(op: Record<string, unknown>): string {
  const sections: string[] = [];
  let hasSubstantiveContent = false;

  if (typeof op["summary"] === "string" && op["summary"].trim()) {
    sections.push(`Summary: ${op["summary"].trim()}`);
  }
  if (typeof op["description"] === "string" && op["description"].trim()) {
    sections.push(`Description: ${op["description"].trim()}`);
    hasSubstantiveContent = true;
  }

  if (Array.isArray(op["parameters"])) {
    for (const p of op["parameters"]) {
      if (isRecord(p) && typeof p["name"] === "string" && typeof p["description"] === "string") {
        const desc = p["description"].trim();
        if (desc) {
          sections.push(`Param ${p["name"]} (${String(p["in"] ?? "")}): ${desc}`);
          hasSubstantiveContent = true;
        }
      }
    }
  }

  if (isRecord(op["requestBody"])) {
    if (
      typeof op["requestBody"]["description"] === "string" &&
      op["requestBody"]["description"].trim()
    ) {
      sections.push(`RequestBody Description: ${op["requestBody"]["description"].trim()}`);
      hasSubstantiveContent = true;
    }
    const reqExamples = collectExamples(op["requestBody"]["content"]);
    if (reqExamples.length > 0) {
      sections.push(...reqExamples);
      hasSubstantiveContent = true;
    }
  }

  if (isRecord(op["responses"])) {
    for (const [code, resp] of Object.entries(op["responses"])) {
      if (!isRecord(resp)) continue;
      const resExamples = collectExamples(resp["content"]);
      if (resExamples.length > 0) {
        hasSubstantiveContent = true;
        for (const ex of resExamples) {
          sections.push(`Response ${code} ${ex}`);
        }
      }
    }
  }

  if (!hasSubstantiveContent) {
    return "";
  }

  const joined = sections.join("\n");
  return joined.length > MAX_PROSE_EXCERPT_CHARS
    ? `${joined.slice(0, MAX_PROSE_EXCERPT_CHARS)}\n...`
    : joined;
}

function findApproximateLine(rawLines: readonly string[], needle: string): number {
  const exactPrefixes = [`${needle}:`, `"${needle}":`, `'${needle}':`];
  for (let i = 0; i < rawLines.length; i += 1) {
    const trimmed = rawLines[i]!.trim();
    if (exactPrefixes.some((prefix) => trimmed.startsWith(prefix))) {
      return i + 1;
    }
  }
  for (let i = 0; i < rawLines.length; i += 1) {
    if (rawLines[i]!.includes(needle)) {
      return i + 1;
    }
  }
  return 1;
}

/**
 * Builds CandidatePairs comparing an OpenAPI spec's own prose descriptions and
 * inline `example`/`examples` blocks against its own structured ContractFacts.
 * Works with ZERO external documentation repository.
 */
export async function buildSpecProseCandidatePairs(
  specPath: string,
  extraction: ExtractionResult,
): Promise<readonly CandidatePair[]> {
  const loaded = await loadOpenApiSpec(specPath);
  const { document } = resolveOpenApiRefs(loaded.document, loaded.specDir);
  const rawLines = (await readFile(loaded.specPath, "utf8")).split(/\r?\n/);
  const relSpec = path.basename(loaded.specPath);

  const factByKey = new Map<string, ContractFact>(extraction.facts.map((f) => [f.operationKey, f]));

  const pairs: CandidatePair[] = [];

  const scanContainer = (container: unknown, isWebhook: boolean): void => {
    if (!isRecord(container)) return;
    for (const [rawKey, pathItem] of Object.entries(container)) {
      if (!isRecord(pathItem)) continue;
      const pathTemplate = isWebhook ? rawKey : rawKey.startsWith("/") ? rawKey : `/${rawKey}`;

      for (const [methodKey, op] of Object.entries(pathItem)) {
        if (!isRecord(op)) continue;
        const method = methodKey.toUpperCase();
        const opKey = isWebhook ? `WEBHOOK ${method} ${pathTemplate}` : `${method} ${pathTemplate}`;
        const fact = factByKey.get(opKey);
        if (!fact) continue;

        const proseAndExamples = extractOperationProseAndExamples(op);
        if (!proseAndExamples) continue;

        const approxLine = findApproximateLine(rawLines, pathTemplate);
        const excerpt = `[OpenAPI Spec Internal Prose & Examples for ${opKey}]\n${proseAndExamples}`;

        pairs.push({
          id: `${relSpec}:${approxLine}::SPEC_PROSE::${opKey}`,
          matchType: "EXACT_METHOD_AND_PATH",
          priority: 2,
          filePath: relSpec,
          absolutePath: loaded.specPath,
          isLlmsTxt: false,
          isAgentContext: false,
          symbolStartLine: approxLine,
          symbolEndLine: approxLine,
          windowStartLine: approxLine,
          windowEndLine: approxLine,
          excerpt,
          matchedSymbol: {
            kind: "INLINE_REF",
            filePath: relSpec,
            startLine: approxLine,
            endLine: approxLine,
            method: fact.method,
            rawUrlOrPath: fact.pathTemplate,
            rawSnippet: opKey,
            inCodeBlock: false,
          },
          contractFact: fact,
        });
      }
    }
  };

  scanContainer(document["paths"], false);
  scanContainer(document["webhooks"] ?? document["x-webhooks"], true);

  return pairs;
}
