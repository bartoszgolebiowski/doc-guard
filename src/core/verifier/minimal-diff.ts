import type { MinimalDiffStatus } from "./types.js";

export interface MinimalDiffValidationResult {
  readonly status: MinimalDiffStatus;
  readonly originalSnippet?: string;
  readonly replacementSnippet?: string;
  readonly fallbackReason?: string;
}

function normalizeNewlines(text: string): string {
  return text.replace(/\r\n/g, "\n");
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) {
    return 0;
  }
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = haystack.indexOf(needle, pos);
    if (idx === -1) {
      break;
    }
    count += 1;
    pos = idx + 1;
  }
  return count;
}

function extractMarkdownHeadings(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^#{1,6}\s+/.test(line));
}

function countCodeFenceLines(text: string): number {
  return text
    .split("\n")
    .filter((line) => /^\s*([`~]{3,})/.test(line)).length;
}

/**
 * VERF-04: Verifies that `originalSnippet` occurs exactly once in `fullFileContent`
 * and that `replacementSnippet` does not delete unrelated sections/headings.
 * Falls back cleanly to explanation-only mode if validation fails.
 */
export function validateMinimalDiff(
  originalSnippet: string | null,
  replacementSnippet: string | null,
  fullFileContent: string,
): MinimalDiffValidationResult {
  if (originalSnippet === null || replacementSnippet === null) {
    return { status: "NOT_PROVIDED" };
  }

  const origNorm = normalizeNewlines(originalSnippet);
  const replNorm = normalizeNewlines(replacementSnippet);
  const fileNorm = normalizeNewlines(fullFileContent);

  if (!origNorm.trim()) {
    return {
      status: "FALLBACK_EXPLANATION_ONLY",
      fallbackReason: "original_snippet was empty.",
    };
  }

  if (origNorm === replNorm) {
    return {
      status: "FALLBACK_EXPLANATION_ONLY",
      fallbackReason: "replacement_snippet is identical to original_snippet (no-op diff).",
    };
  }

  const occurrences = countOccurrences(fileNorm, origNorm);
  if (occurrences === 0) {
    return {
      status: "FALLBACK_EXPLANATION_ONLY",
      fallbackReason: "original_snippet was not found verbatim in the target file.",
    };
  }

  if (occurrences > 1) {
    return {
      status: "FALLBACK_EXPLANATION_ONLY",
      fallbackReason: `original_snippet matched ${occurrences} locations in the target file (must be unique).`,
    };
  }

  // Guard against deleting Markdown headings / unrelated sections
  const origHeadings = extractMarkdownHeadings(origNorm);
  if (origHeadings.length > 0) {
    const replHeadingSet = new Set(extractMarkdownHeadings(replNorm));
    const droppedHeading = origHeadings.find((h) => !replHeadingSet.has(h));
    if (droppedHeading) {
      return {
        status: "FALLBACK_EXPLANATION_ONLY",
        fallbackReason: `replacement_snippet would delete Markdown heading "${droppedHeading}".`,
      };
    }
  }

  // Guard against dropping Markdown code fence delimiters (which breaks MDX/Markdown syntax)
  const origFences = countCodeFenceLines(origNorm);
  const replFences = countCodeFenceLines(replNorm);
  if (origFences > 0 && replFences < origFences) {
    return {
      status: "FALLBACK_EXPLANATION_ONLY",
      fallbackReason: `replacement_snippet would drop a Markdown code fence delimiter (${origFences} -> ${replFences}).`,
    };
  }

  // Guard against deleting multi-line blocks completely or > 60% shrinkage on >= 4-line snippets
  const origLines = origNorm.split("\n").filter((l) => l.trim().length > 0);
  const replLines = replNorm.split("\n").filter((l) => l.trim().length > 0);
  if (origLines.length >= 2 && replLines.length === 0) {
    return {
      status: "FALLBACK_EXPLANATION_ONLY",
      fallbackReason: "replacement_snippet would delete a multi-line block completely.",
    };
  }
  if (origLines.length >= 4 && replLines.length < Math.ceil(origLines.length * 0.4)) {
    return {
      status: "FALLBACK_EXPLANATION_ONLY",
      fallbackReason: `replacement_snippet deletes too many lines (${origLines.length} -> ${replLines.length}), risking unrelated prose removal.`,
    };
  }

  return {
    status: "VALID",
    originalSnippet: origNorm,
    replacementSnippet: replNorm,
  };
}
