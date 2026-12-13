import type { DocFileIndex, DocSymbol, HttpMethod } from "../types.js";

const VALID_METHODS = new Set<HttpMethod>([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
]);

const CURL_FLAGS_WITH_VALUE = new Set([
  "-H",
  "--header",
  "-u",
  "--user",
  "-A",
  "--user-agent",
  "-e",
  "--referer",
  "-o",
  "--output",
  "-d",
  "--data",
  "--data-raw",
  "--data-binary",
  "--data-urlencode",
  "--data-ascii",
  "-F",
  "--form",
  "--form-string",
  "-b",
  "--cookie",
  "-c",
  "--cookie-jar",
  "-T",
  "--upload-file",
  "--connect-timeout",
  "-m",
  "--max-time",
  "-x",
  "--proxy",
  "--cert",
  "--key",
  "--cacert",
  "--resolve",
  "--json",
]);

const CURL_DATA_FLAGS = new Set([
  "-d",
  "--data",
  "--data-raw",
  "--data-binary",
  "--data-urlencode",
  "--data-ascii",
  "-F",
  "--form",
  "--form-string",
  "--json",
]);

function normalizeMethod(raw: string | undefined): HttpMethod | undefined {
  if (!raw) {
    return undefined;
  }
  const upper = raw.toUpperCase() as HttpMethod;
  return VALID_METHODS.has(upper) ? upper : undefined;
}

function tokenizeShellCommand(cmd: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let isEscaped = false;

  for (let i = 0; i < cmd.length; i += 1) {
    const ch = cmd[i]!;
    if (isEscaped) {
      current += ch;
      isEscaped = false;
      continue;
    }
    if (ch === "\\" && quote !== "'") {
      isEscaped = true;
      continue;
    }
    if (quote !== null) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += ch;
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

function collectJsonKeysFromObject(obj: unknown, out: Set<string>, depth = 0): void {
  if (depth > 4 || obj === null || typeof obj !== "object") {
    return;
  }
  if (Array.isArray(obj)) {
    for (const item of obj.slice(0, 5)) {
      collectJsonKeysFromObject(item, out, depth + 1);
    }
    return;
  }
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    out.add(key);
    collectJsonKeysFromObject(value, out, depth + 1);
  }
}

function extractJsonKeysBestEffort(rawJson: string): string[] {
  const trimmed = rawJson.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
    return [];
  }

  // Clean common doc truncation markers and trailing commas
  const cleaned = trimmed
    .replace(/\/\/[^\n]*/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\.\.\.\s*,?\s*$/gm, "")
    .replace(/,\s*([}\]])/g, "$1");

  const keys = new Set<string>();
  try {
    const parsed: unknown = JSON.parse(cleaned);
    collectJsonKeysFromObject(parsed, keys);
  } catch {
    // Regex fallback for partial/truncated JSON snippets
    const keyRegex = /"([A-Za-z_][A-Za-z0-9_.-]*)"\s*:/g;
    let match: RegExpExecArray | null;
    while ((match = keyRegex.exec(cleaned)) !== null) {
      if (match[1]) {
        keys.add(match[1]);
      }
    }
  }
  return Array.from(keys).sort();
}

function looksLikeCurlTargetUrl(token: string): boolean {
  if (!token || token.startsWith("-")) {
    return false;
  }
  if (/^https?:\/\//i.test(token)) {
    return true;
  }
  if (token.startsWith("/")) {
    return true;
  }
  if (/^(\$[A-Za-z_][A-Za-z0-9_]*|\$\{[^}]+\}|<[^>]+>|\{\{[^}]+\}\})\/.+/.test(token)) {
    return true;
  }
  return false;
}

interface ParsedCurl {
  readonly method: HttpMethod;
  readonly url: string;
  readonly jsonKeys: readonly string[];
}

function parseCurlCommand(logicalCmd: string): ParsedCurl | undefined {
  const tokens = tokenizeShellCommand(logicalCmd);
  const curlIdx = tokens.findIndex((t) => t === "curl" || t.endsWith("/curl"));
  if (curlIdx < 0) {
    return undefined;
  }

  let explicitMethod: HttpMethod | undefined;
  let hasDataFlag = false;
  let forceGet = false;
  let targetUrl: string | undefined;
  const jsonKeys = new Set<string>();

  for (let i = curlIdx + 1; i < tokens.length; i += 1) {
    const token = tokens[i]!;

    if (token === "-G" || token === "--get") {
      forceGet = true;
      continue;
    }

    if (token === "-X" || token === "--request") {
      const next = tokens[i + 1];
      explicitMethod = normalizeMethod(next);
      i += 1;
      continue;
    }

    if (token.startsWith("-X") && token.length > 2) {
      explicitMethod = normalizeMethod(token.slice(2));
      continue;
    }

    if (token.startsWith("--request=")) {
      explicitMethod = normalizeMethod(token.slice("--request=".length));
      continue;
    }

    if (token === "--url") {
      const next = tokens[i + 1];
      if (next) {
        targetUrl = next;
      }
      i += 1;
      continue;
    }

    if (token.startsWith("--url=")) {
      targetUrl = token.slice("--url=".length);
      continue;
    }

    // Handle --flag=value forms
    const eqIdx = token.indexOf("=");
    if (token.startsWith("--") && eqIdx > 2) {
      const flagName = token.slice(0, eqIdx);
      const flagVal = token.slice(eqIdx + 1);
      if (CURL_DATA_FLAGS.has(flagName)) {
        hasDataFlag = true;
        for (const k of extractJsonKeysBestEffort(flagVal)) {
          jsonKeys.add(k);
        }
      }
      continue;
    }

    if (CURL_FLAGS_WITH_VALUE.has(token)) {
      const next = tokens[i + 1];
      if (CURL_DATA_FLAGS.has(token)) {
        hasDataFlag = true;
        if (next) {
          for (const k of extractJsonKeysBestEffort(next)) {
            jsonKeys.add(k);
          }
        }
      }
      i += 1;
      continue;
    }

    if (token.startsWith("-")) {
      continue;
    }

    if (!targetUrl && looksLikeCurlTargetUrl(token)) {
      targetUrl = token;
    }
  }

  if (!targetUrl) {
    return undefined;
  }

  return {
    method: explicitMethod ?? (forceGet ? "GET" : hasDataFlag ? "POST" : "GET"),
    url: targetUrl,
    jsonKeys: Array.from(jsonKeys).sort(),
  };
}

function scanFencedBlock(
  relativePath: string,
  lang: string,
  blockLines: readonly string[],
  blockStartLine: number,
  symbols: DocSymbol[],
): void {
  const langLower = lang.toLowerCase();

  // 1. Scan for curl commands (joining backslash continuations)
  let i = 0;
  let foundCurl = false;
  while (i < blockLines.length) {
    const line = blockLines[i]!;
    if (/^\s*(?:\$\s*)?curl(?:\s|$)/.test(line)) {
      const cmdStartOffset = i;
      const parts: string[] = [];
      let inSingleQuote = false;
      let inDoubleQuote = false;

      while (i < blockLines.length) {
        const cur = blockLines[i]!;
        const trimmedEnd = cur.trimEnd();
        const hasLineContinuation = trimmedEnd.endsWith("\\");

        // Track unclosed quotes for multi-line JSON -d '...' payloads
        for (let c = 0; c < cur.length; c += 1) {
          const ch = cur[c]!;
          const prev = c > 0 ? cur[c - 1] : "";
          if (ch === "'" && !inDoubleQuote) {
            inSingleQuote = !inSingleQuote;
          } else if (ch === '"' && !inSingleQuote && prev !== "\\") {
            inDoubleQuote = !inDoubleQuote;
          }
        }

        if (hasLineContinuation) {
          parts.push(trimmedEnd.slice(0, -1));
          i += 1;
          continue;
        }

        parts.push(cur);
        if (inSingleQuote || inDoubleQuote) {
          i += 1;
          continue;
        }
        break;
      }

      const cmdEndOffset = Math.min(i, blockLines.length - 1);
      const logicalCmd = parts.join(" ");
      const parsed = parseCurlCommand(logicalCmd);
      if (parsed) {
        foundCurl = true;
        symbols.push({
          kind: "CURL",
          filePath: relativePath,
          startLine: blockStartLine + cmdStartOffset,
          endLine: blockStartLine + cmdEndOffset,
          method: parsed.method,
          rawUrlOrPath: parsed.url,
          ...(parsed.jsonKeys.length > 0 ? { jsonKeys: parsed.jsonKeys } : {}),
          rawSnippet: blockLines.slice(cmdStartOffset, cmdEndOffset + 1).join("\n"),
          inCodeBlock: true,
          ...(lang ? { codeBlockLang: lang } : {}),
        });
      }
    }
    i += 1;
  }

  if (foundCurl) {
    return;
  }

  // 2. Scan for raw HTTP blocks (e.g., "POST /v2/customers HTTP/1.1")
  const rawHttpRegex =
    /^\s*(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/\S+|https?:\/\/\S+)(?:\s+HTTP\/[\d.]+)?\s*$/;
  let foundRawHttp = false;
  for (let idx = 0; idx < blockLines.length; idx += 1) {
    const line = blockLines[idx]!;
    const match = rawHttpRegex.exec(line);
    if (match) {
      const method = normalizeMethod(match[1]);
      const target = match[2];
      if (method && target) {
        foundRawHttp = true;
        // Check if there is a JSON body later in the same raw HTTP block
        const bodyText = blockLines.slice(idx + 1).join("\n");
        const jsonStart = bodyText.indexOf("{");
        const jsonKeys = jsonStart >= 0 ? extractJsonKeysBestEffort(bodyText.slice(jsonStart)) : [];
        symbols.push({
          kind: "RAW_HTTP",
          filePath: relativePath,
          startLine: blockStartLine + idx,
          endLine: blockStartLine + blockLines.length - 1,
          method,
          rawUrlOrPath: target,
          ...(jsonKeys.length > 0 ? { jsonKeys } : {}),
          rawSnippet: blockLines.slice(idx).join("\n"),
          inCodeBlock: true,
          ...(lang ? { codeBlockLang: lang } : {}),
        });
      }
    }
  }
  if (foundRawHttp) {
    return;
  }

  // 3. Standalone JSON code block
  if (langLower === "json" || langLower === "jsonc" || langLower === "json5") {
    const rawBlock = blockLines.join("\n");
    const jsonKeys = extractJsonKeysBestEffort(rawBlock);
    if (jsonKeys.length > 0) {
      symbols.push({
        kind: "JSON_BLOCK",
        filePath: relativePath,
        startLine: blockStartLine,
        endLine: blockStartLine + blockLines.length - 1,
        jsonKeys,
        rawSnippet: rawBlock,
        inCodeBlock: true,
        codeBlockLang: lang,
      });
    }
    return;
  }

  // 4. Lightweight HTTP client calls (fetch / axios / requests)
  for (let idx = 0; idx < blockLines.length; idx += 1) {
    const line = blockLines[idx]!;

    // axios.post("...", ...) or requests.get("...", ...)
    const clientMethodMatch =
      /\b(?:axios|requests|http|client)\.(get|post|put|patch|delete|head|options)\s*\(\s*[`'"]([^`'"]+)[`'"]/i.exec(
        line,
      );
    if (clientMethodMatch) {
      const method = normalizeMethod(clientMethodMatch[1]);
      const target = clientMethodMatch[2];
      if (method && target && looksLikeCurlTargetUrl(target)) {
        symbols.push({
          kind: "HTTP_CLIENT",
          filePath: relativePath,
          startLine: blockStartLine + idx,
          endLine: blockStartLine + idx,
          method,
          rawUrlOrPath: target,
          rawSnippet: line.trim(),
          inCodeBlock: true,
          ...(lang ? { codeBlockLang: lang } : {}),
        });
        continue;
      }
    }

    // fetch("https://..." or "/..." or `${BASE_URL}/...`, { method: "POST" })
    const fetchMatch = /\bfetch\s*\(\s*[`'"]([^`'"]+)[`'"]/.exec(line);
    if (fetchMatch) {
      const target = fetchMatch[1];
      if (target && looksLikeCurlTargetUrl(target)) {
        const nearby = blockLines.slice(idx, Math.min(idx + 5, blockLines.length)).join("\n");
        const methodMatch = /\bmethod\s*:\s*['"](GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)['"]/i.exec(
          nearby,
        );
        const method = normalizeMethod(methodMatch?.[1]) ?? "GET";
        symbols.push({
          kind: "HTTP_CLIENT",
          filePath: relativePath,
          startLine: blockStartLine + idx,
          endLine: blockStartLine + idx,
          method,
          rawUrlOrPath: target,
          rawSnippet: line.trim(),
          inCodeBlock: true,
          ...(lang ? { codeBlockLang: lang } : {}),
        });
      }
    }
  }
}

function scanProseLine(
  relativePath: string,
  line: string,
  lineNumber: number,
  symbols: DocSymbol[],
): void {
  const seenOnLine = new Set<string>();

  // 1. Explicit "METHOD /path" or "METHOD https://..." references (including markdown tables & bold/code wrappers)
  const methodPathRegex =
    /\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)[*`]*\s*(?:\|\s*)?[*`]*((?:https?:\/\/[^\s`"')>|]+)|(?:\/[A-Za-z0-9._~:/@!$&'*+,;=%{}-]+))/g;
  let match: RegExpExecArray | null;
  while ((match = methodPathRegex.exec(line)) !== null) {
    const method = normalizeMethod(match[1]);
    const target = match[2]?.replace(/[.,;:`'")\]]+$/, "");
    if (!method || !target) {
      continue;
    }
    const key = `${method}::${target}`;
    if (seenOnLine.has(key)) {
      continue;
    }
    seenOnLine.add(key);
    symbols.push({
      kind: "INLINE_REF",
      filePath: relativePath,
      startLine: lineNumber,
      endLine: lineNumber,
      method,
      rawUrlOrPath: target,
      rawSnippet: `${method} ${target}`,
      inCodeBlock: false,
    });
  }

  // 2. Standalone full URLs in prose (skip image links ![alt](url) and URLs already captured with method)
  const urlRegex = /https?:\/\/[^\s`"')>\]]+/g;
  while ((match = urlRegex.exec(line)) !== null) {
    const url = match[0].replace(/[.,;:`'")\]]+$/, "");
    const matchIndex = match.index;
    // Skip Markdown image syntax ![...](https://...)
    const before = line.slice(Math.max(0, matchIndex - 2), matchIndex);
    if (before.endsWith("](") && line.slice(0, matchIndex).includes("![")) {
      continue;
    }
    // Skip if already captured as part of METHOD https://...
    let alreadyCaptured = false;
    for (const key of seenOnLine) {
      if (key.endsWith(`::${url}`)) {
        alreadyCaptured = true;
        break;
      }
    }
    if (alreadyCaptured) {
      continue;
    }
    seenOnLine.add(`URL::${url}`);
    symbols.push({
      kind: "URL_REF",
      filePath: relativePath,
      startLine: lineNumber,
      endLine: lineNumber,
      rawUrlOrPath: url,
      rawSnippet: url,
      inCodeBlock: false,
    });
  }
}

const HTML_IGNORE_START_RE = /<!--\s*docguard-ignore-start\b[^>]*-->/i;
const HTML_IGNORE_END_RE = /<!--\s*docguard-ignore-end\b[^>]*-->/i;
const HTML_IGNORE_NEXT_RE = /<!--\s*docguard-ignore-next-line\b[^>]*-->/i;
const CODE_IGNORE_NEXT_RE = /(?:^|\s)(?:#|\/\/)\s*docguard-ignore-next-line\b/i;
const CODE_IGNORE_INLINE_RE = /(?:^|\s)(?:#|\/\/)\s*docguard-ignore(?!-start|-end|-next-line)\b/i;
const FENCE_OPEN_RE = /^\s*([`~]{3,})\s*([^\s`~]*)/;
const FENCE_CLOSE_RE = /^\s*([`~]{3,})\s*$/;

interface FenceInfo {
  readonly char: "`" | "~";
  readonly len: number;
  readonly lang: string;
}

function parseFenceOpen(line: string): FenceInfo | undefined {
  const match = FENCE_OPEN_RE.exec(line);
  if (!match?.[1]) {
    return undefined;
  }
  return {
    char: match[1][0] as "`" | "~",
    len: match[1].length,
    lang: match[2] ?? "",
  };
}

function isFenceClose(line: string, fence: Pick<FenceInfo, "char" | "len">): boolean {
  const match = FENCE_CLOSE_RE.exec(line);
  return Boolean(match?.[1] && match[1][0] === fence.char && match[1].length >= fence.len);
}

function findFenceEndIndex(lines: readonly string[], openIdx: number, fence: FenceInfo): number {
  for (let j = openIdx + 1; j < lines.length; j += 1) {
    if (isFenceClose(lines[j]!, fence)) {
      return j;
    }
  }
  return lines.length - 1;
}

function computeSuppressedLines(lines: readonly string[]): Set<number> {
  const suppressed = new Set<number>();
  let inIgnoreBlock = false;
  let activeFence: FenceInfo | undefined;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const lineNumber = i + 1;

    if (activeFence) {
      if (inIgnoreBlock) {
        suppressed.add(lineNumber);
      }
      if (isFenceClose(line, activeFence)) {
        activeFence = undefined;
      } else if (CODE_IGNORE_NEXT_RE.test(line)) {
        suppressed.add(lineNumber);
        if (i + 1 < lines.length) {
          suppressed.add(lineNumber + 1);
        }
      } else if (CODE_IGNORE_INLINE_RE.test(line)) {
        suppressed.add(lineNumber);
      }
      continue;
    }

    if (HTML_IGNORE_START_RE.test(line)) {
      inIgnoreBlock = true;
      suppressed.add(lineNumber);
      continue;
    }
    if (HTML_IGNORE_END_RE.test(line)) {
      inIgnoreBlock = false;
      suppressed.add(lineNumber);
      continue;
    }
    if (inIgnoreBlock) {
      suppressed.add(lineNumber);
    }

    if (HTML_IGNORE_NEXT_RE.test(line)) {
      suppressed.add(lineNumber);
      let targetIdx = i + 1;
      while (targetIdx < lines.length && lines[targetIdx]!.trim() === "") {
        targetIdx += 1;
      }
      if (targetIdx < lines.length) {
        const nextFence = parseFenceOpen(lines[targetIdx]!);
        const endIdx = nextFence ? findFenceEndIndex(lines, targetIdx, nextFence) : targetIdx;
        for (let j = targetIdx; j <= endIdx; j += 1) {
          suppressed.add(j + 1);
        }
      }
      continue;
    }

    activeFence = parseFenceOpen(line);
  }

  return suppressed;
}

function isSymbolSuppressed(symbol: DocSymbol, suppressedLines: ReadonlySet<number>): boolean {
  if (suppressedLines.size === 0) {
    return false;
  }
  for (let ln = symbol.startLine; ln <= symbol.endLine; ln += 1) {
    if (suppressedLines.has(ln)) {
      return true;
    }
  }
  return false;
}

export function scanDocContent(
  relativePath: string,
  absolutePath: string,
  content: string,
  isLlmsTxt: boolean,
  isAgentContext = false,
): DocFileIndex {
  const lines = content.split(/\r?\n/);
  const suppressedLines = computeSuppressedLines(lines);
  const rawSymbols: DocSymbol[] = [];

  let lineIdx = 0;

  // Skip YAML frontmatter if present on line 1
  if (lines[0]?.trim() === "---") {
    let closingIdx = -1;
    for (let i = 1; i < lines.length; i += 1) {
      if (lines[i]?.trim() === "---") {
        closingIdx = i;
        break;
      }
    }
    if (closingIdx > 0) {
      lineIdx = closingIdx + 1;
    }
  }

  let activeFence: FenceInfo | undefined;
  let fenceBodyStartLine = 0;
  let fenceBodyLines: string[] = [];

  while (lineIdx < lines.length) {
    const line = lines[lineIdx]!;
    const lineNumber = lineIdx + 1;

    if (!activeFence) {
      const opened = parseFenceOpen(line);
      if (opened) {
        activeFence = opened;
        fenceBodyStartLine = lineNumber + 1;
        fenceBodyLines = [];
      } else {
        scanProseLine(relativePath, line, lineNumber, rawSymbols);
      }
    } else if (isFenceClose(line, activeFence)) {
      scanFencedBlock(
        relativePath,
        activeFence.lang,
        fenceBodyLines,
        fenceBodyStartLine,
        rawSymbols,
      );
      activeFence = undefined;
      fenceBodyLines = [];
    } else {
      fenceBodyLines.push(line);
    }

    lineIdx += 1;
  }

  // Flush unclosed fence if file ended inside a code block
  if (activeFence && fenceBodyLines.length > 0) {
    scanFencedBlock(relativePath, activeFence.lang, fenceBodyLines, fenceBodyStartLine, rawSymbols);
  }

  const symbols: DocSymbol[] = [];
  let suppressedSymbols = 0;
  for (const sym of rawSymbols) {
    if (isSymbolSuppressed(sym, suppressedLines)) {
      suppressedSymbols += 1;
    } else {
      symbols.push(sym);
    }
  }

  return {
    relativePath,
    absolutePath,
    isLlmsTxt,
    isAgentContext,
    suppressedSymbols,
    lines,
    symbols,
  };
}
