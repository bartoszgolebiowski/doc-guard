import {
  CONTRADICTION_CATEGORIES,
  FINDING_SEVERITIES,
  type ContradictionCategory,
  type FindingSeverity,
  type RawVerdict,
} from "./types.js";

const CATEGORY_SET = new Set<string>(CONTRADICTION_CATEGORIES);
const SEVERITY_SET = new Set<string>(FINDING_SEVERITIES);

function stripMarkdownJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = /^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```$/i.exec(trimmed);
  if (fenceMatch && fenceMatch[1] !== undefined) {
    return fenceMatch[1].trim();
  }
  return trimmed;
}

/**
 * Splits prose into sentences while avoiding breaks on version numbers (v2.0),
 * decimals (0.85), or paths/identifiers. Caps explanation to at most 2 sentences.
 */
export function enforceMaxTwoSentences(text: string): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return "";
  }

  // Split only on sentence-ending punctuation followed by whitespace + uppercase/quote/backtick
  const parts: string[] = [];
  let current = "";
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i]!;
    current += ch;
    const isEndPunct = ch === "." || ch === "!" || ch === "?";
    if (!isEndPunct) {
      continue;
    }
    const prev = i > 0 ? normalized[i - 1]! : "";
    const next = i + 1 < normalized.length ? normalized[i + 1]! : "";
    const nextAfterSpace = i + 2 < normalized.length ? normalized[i + 2]! : "";
    // Avoid splitting decimals like 0.85 or e.g.
    if (ch === "." && /\d/.test(prev) && /\d/.test(next)) {
      continue;
    }
    if (next === " " && /[A-Z`"'(\[]/.test(nextAfterSpace)) {
      parts.push(current.trim());
      current = "";
      if (parts.length === 2) {
        break;
      }
    }
  }
  if (parts.length < 2 && current.trim()) {
    parts.push(current.trim());
  }
  return parts.slice(0, 2).join(" ");
}

export function parseAndValidateVerdict(rawResponse: string): RawVerdict {
  const cleaned = stripMarkdownJsonFence(rawResponse);

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid JSON verdict from LLM: ${msg}`);
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("LLM verdict must be a JSON object.");
  }

  const obj = parsed as Record<string, unknown>;

  if (typeof obj["is_contradiction"] !== "boolean") {
    throw new Error('LLM verdict field "is_contradiction" must be a boolean.');
  }
  const isContradiction = obj["is_contradiction"];

  if (
    typeof obj["confidence"] !== "number" ||
    !Number.isFinite(obj["confidence"]) ||
    obj["confidence"] < 0 ||
    obj["confidence"] > 1
  ) {
    throw new Error('LLM verdict field "confidence" must be a number between 0.0 and 1.0.');
  }
  const confidence = obj["confidence"];

  let category: ContradictionCategory | null = null;
  if (obj["category"] !== null && obj["category"] !== undefined) {
    if (typeof obj["category"] !== "string") {
      throw new Error(`Invalid LLM verdict category: ${String(obj["category"])}`);
    }
    const normalizedCat = obj["category"].trim().toUpperCase();
    if (normalizedCat && !CATEGORY_SET.has(normalizedCat)) {
      throw new Error(`Invalid LLM verdict category: ${String(obj["category"])}`);
    }
    category = normalizedCat ? (normalizedCat as ContradictionCategory) : null;
  }

  let severity: FindingSeverity | null = null;
  if (obj["severity"] !== null && obj["severity"] !== undefined) {
    if (typeof obj["severity"] !== "string") {
      throw new Error(`Invalid LLM verdict severity: ${String(obj["severity"])}`);
    }
    const normalizedSev = obj["severity"].trim().toUpperCase();
    if (normalizedSev && !SEVERITY_SET.has(normalizedSev)) {
      throw new Error(`Invalid LLM verdict severity: ${String(obj["severity"])}`);
    }
    severity = normalizedSev ? (normalizedSev as FindingSeverity) : null;
  }

  let contractCitation = "";
  if (obj["contract_citation"] !== null && obj["contract_citation"] !== undefined) {
    if (typeof obj["contract_citation"] !== "string") {
      throw new Error('LLM verdict field "contract_citation" must be a string or null.');
    }
    contractCitation = obj["contract_citation"].trim();
  }

  let explanation = "";
  if (obj["explanation"] !== null && obj["explanation"] !== undefined) {
    if (typeof obj["explanation"] !== "string") {
      throw new Error('LLM verdict field "explanation" must be a string or null.');
    }
    explanation = enforceMaxTwoSentences(obj["explanation"]);
  }

  const originalSnippet =
    obj["original_snippet"] === null || obj["original_snippet"] === undefined
      ? null
      : typeof obj["original_snippet"] === "string"
        ? obj["original_snippet"]
        : (() => {
            throw new Error('LLM verdict field "original_snippet" must be a string or null.');
          })();

  const replacementSnippet =
    obj["replacement_snippet"] === null || obj["replacement_snippet"] === undefined
      ? null
      : typeof obj["replacement_snippet"] === "string"
        ? obj["replacement_snippet"]
        : (() => {
            throw new Error('LLM verdict field "replacement_snippet" must be a string or null.');
          })();

  if (isContradiction) {
    if (!category) {
      throw new Error('Contradiction verdict must include a valid "category".');
    }
    if (!severity) {
      throw new Error('Contradiction verdict must include a valid "severity".');
    }
    if (!contractCitation) {
      throw new Error('Contradiction verdict must include a non-empty "contract_citation".');
    }
    if (!explanation) {
      throw new Error('Contradiction verdict must include a non-empty "explanation".');
    }
  }

  return {
    is_contradiction: isContradiction,
    category,
    severity,
    confidence,
    contract_citation: contractCitation,
    explanation,
    original_snippet: originalSnippet,
    replacement_snippet: replacementSnippet,
  };
}
