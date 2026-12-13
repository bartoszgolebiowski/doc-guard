export const REDACTED_SECRET_MARKER = "[REDACTED_SECRET]";

export interface RedactionResult {
  readonly text: string;
  readonly redactedCount: number;
}

const PLACEHOLDER_HINT_RE =
  /(?:your[_-]?|example|placeholder|dummy|sample|fake|replace[_-]?me|insert[_-]?|my[_-]?secret|test[_-]?token|xxx+|000000|123456)/i;

function isLikelyPlaceholder(value: string): boolean {
  if (PLACEHOLDER_HINT_RE.test(value)) {
    return true;
  }
  if (value.startsWith("<") || value.includes("${") || value.includes("{{")) {
    return true;
  }
  // Low-diversity repeated strings like "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  const uniqueChars = new Set(value.toLowerCase()).size;
  return uniqueChars < 6;
}

const SECRET_PATTERNS: readonly RegExp[] = [
  // OpenAI / Stripe live-style secret keys (sk_test_* is intentionally excluded)
  /\b(?:sk-proj-[A-Za-z0-9_-]{20,}|sk_live_[A-Za-z0-9]{16,}|rk_live_[A-Za-z0-9]{16,}|sk-[A-Za-z0-9]{24,})\b/g,
  // GitHub personal access / OAuth tokens
  /\b(?:ghp_[A-Za-z0-9]{30,}|gho_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/g,
  // AWS Access Key IDs
  /\bAKIA[0-9A-Z]{16}\b/g,
  // Real 3-segment JWTs
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  // High-entropy Bearer tokens (>= 32 chars)
  /(?<=\bBearer\s+)[A-Za-z0-9._~+/-]{32,}=*/g,
];

/**
 * Deterministically redacts accidental live secrets/credentials from a documentation
 * excerpt before it is sent to a BYOK LLM or written into reports, while preserving
 * illustrative doc placeholders (e.g. YOUR_API_KEY, sk_test_123, <TOKEN>).
 */
export function redactSecrets(input: string): RedactionResult {
  let text = input;
  let redactedCount = 0;

  for (const regex of SECRET_PATTERNS) {
    text = text.replace(regex, (match) => {
      if (isLikelyPlaceholder(match)) {
        return match;
      }
      redactedCount += 1;
      return REDACTED_SECRET_MARKER;
    });
  }

  return { text, redactedCount };
}
