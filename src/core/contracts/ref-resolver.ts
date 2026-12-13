import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import YAML from "yaml";
import type { ExtractionWarning } from "../types.js";

export interface ResolveRefsOptions {
  readonly maxDepth?: number;
}

export interface ResolvedDocumentResult {
  readonly document: Record<string, unknown>;
  readonly warnings: ExtractionWarning[];
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function decodeJsonPointerSegment(segment: string): string {
  let uriDecoded = segment;
  try {
    uriDecoded = decodeURIComponent(segment);
  } catch {
    // Keep raw segment if percent-encoding is malformed
  }
  return uriDecoded.replace(/~1/g, "/").replace(/~0/g, "~");
}

function lookupJsonPointer(root: unknown, pointer: string): { found: boolean; value: unknown } {
  if (pointer === "" || pointer === "#") {
    return { found: true, value: root };
  }
  const normalized = pointer.startsWith("#/")
    ? pointer.slice(2)
    : pointer.startsWith("/")
      ? pointer.slice(1)
      : pointer;
  const segments = normalized.split("/").map(decodeJsonPointerSegment);

  let current: unknown = root;
  for (const segment of segments) {
    if (Array.isArray(current)) {
      const idx = Number(segment);
      if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) {
        return { found: false, value: undefined };
      }
      current = current[idx];
    } else if (isPlainRecord(current)) {
      if (!(segment in current)) {
        return { found: false, value: undefined };
      }
      current = current[segment];
    } else {
      return { found: false, value: undefined };
    }
  }
  return { found: true, value: current };
}

function isPathInsideRoot(rootDir: string, candidatePath: string): boolean {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedCandidate = path.resolve(candidatePath);
  const relative = path.relative(resolvedRoot, resolvedCandidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function mergeAllOfItems(items: unknown[]): Record<string, unknown> {
  const merged: Record<string, unknown> = {};
  const mergedProps: Record<string, unknown> = {};
  const mergedRequired = new Set<string>();
  let hasProps = false;

  for (const item of items) {
    if (!isPlainRecord(item)) {
      continue;
    }
    for (const [key, value] of Object.entries(item)) {
      if (key === "properties" && isPlainRecord(value)) {
        hasProps = true;
        for (const [propName, propSchema] of Object.entries(value)) {
          mergedProps[propName] = propSchema;
        }
      } else if (key === "required" && Array.isArray(value)) {
        for (const req of value) {
          if (typeof req === "string") {
            mergedRequired.add(req);
          }
        }
      } else if (key !== "allOf") {
        merged[key] = value;
      }
    }
  }

  if (hasProps) {
    merged["properties"] = mergedProps;
    if (merged["type"] === undefined) {
      merged["type"] = "object";
    }
  }
  if (mergedRequired.size > 0) {
    merged["required"] = Array.from(mergedRequired).sort();
  }
  return merged;
}

export function resolveOpenApiRefs(
  document: Record<string, unknown>,
  specDir: string,
  options?: ResolveRefsOptions,
): ResolvedDocumentResult {
  const maxDepth = options?.maxDepth ?? 6;
  const rootBoundaryDir = path.resolve(specDir);
  const warnings: ExtractionWarning[] = [];
  const warningKeys = new Set<string>();
  const fileCache = new Map<string, Record<string, unknown>>();

  const addWarning = (warning: ExtractionWarning): void => {
    const key = `${warning.code}::${warning.pointer}`;
    if (!warningKeys.has(key)) {
      warningKeys.add(key);
      warnings.push(warning);
    }
  };

  let canonicalRootDir = rootBoundaryDir;
  try {
    canonicalRootDir = realpathSync(rootBoundaryDir);
  } catch {
    // Keep resolved path if specDir is virtual
  }

  const loadLocalFile = (
    filePath: string,
    originalRef: string,
  ): Record<string, unknown> | undefined => {
    const resolvedFile = path.resolve(filePath);
    if (!isPathInsideRoot(rootBoundaryDir, resolvedFile)) {
      addWarning({
        code: "BLOCKED_PATH_TRAVERSAL_REF",
        pointer: originalRef,
        message: `Blocked $ref "${originalRef}" resolving outside spec directory "${rootBoundaryDir}".`,
      });
      return undefined;
    }

    let canonicalFile = resolvedFile;
    try {
      canonicalFile = realpathSync(resolvedFile);
      if (!isPathInsideRoot(canonicalRootDir, canonicalFile)) {
        addWarning({
          code: "BLOCKED_PATH_TRAVERSAL_REF",
          pointer: originalRef,
          message: `Blocked symlink $ref "${originalRef}" resolving outside spec directory.`,
        });
        return undefined;
      }
    } catch {
      // File may not exist; fall through to readFileSync to emit UNRESOLVED_REF
    }

    const cached = fileCache.get(canonicalFile);
    if (cached) {
      return cached;
    }

    try {
      const content = readFileSync(canonicalFile, "utf8");
      const parsed: unknown = YAML.parse(content, { maxAliasCount: 10_000 });
      if (!isPlainRecord(parsed)) {
        addWarning({
          code: "UNRESOLVED_REF",
          pointer: originalRef,
          message: `External $ref "${originalRef}" did not parse to a YAML/JSON object.`,
        });
        return undefined;
      }
      fileCache.set(canonicalFile, parsed);
      return parsed;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      addWarning({
        code: "UNRESOLVED_REF",
        pointer: originalRef,
        message: `Failed to load local $ref "${originalRef}": ${message}`,
      });
      return undefined;
    }
  };

  const resolveNode = (
    node: unknown,
    currentDoc: Record<string, unknown>,
    currentFile: string,
    activeStack: ReadonlySet<string>,
    depth: number,
  ): unknown => {
    const currentDir = path.dirname(currentFile);
    if (Array.isArray(node)) {
      return node.map((item) => resolveNode(item, currentDoc, currentFile, activeStack, depth));
    }

    if (!isPlainRecord(node)) {
      return node;
    }

    if (typeof node["$ref"] === "string") {
      const refValue = node["$ref"];

      if (/^https?:\/\//i.test(refValue)) {
        addWarning({
          code: "BLOCKED_REMOTE_REF",
          pointer: refValue,
          message: `Blocked remote $ref "${refValue}". Remote network $ref fetching is disabled by default.`,
        });
        return { $unresolvedRef: refValue };
      }

      if (/^file:\/\//i.test(refValue)) {
        addWarning({
          code: "BLOCKED_PATH_TRAVERSAL_REF",
          pointer: refValue,
          message: `Blocked file:// URI $ref "${refValue}".`,
        });
        return { $unresolvedRef: refValue };
      }

      let targetDoc: Record<string, unknown> = currentDoc;
      let targetFile = currentFile;
      let pointerPart = refValue;
      let canonicalKey: string;

      if (refValue.startsWith("#")) {
        canonicalKey = `${currentFile}${refValue}`;
      } else {
        const hashIdx = refValue.indexOf("#");
        const filePart = hashIdx >= 0 ? refValue.slice(0, hashIdx) : refValue;
        pointerPart = hashIdx >= 0 ? refValue.slice(hashIdx) : "#";

        if (path.isAbsolute(filePart)) {
          addWarning({
            code: "BLOCKED_PATH_TRAVERSAL_REF",
            pointer: refValue,
            message: `Blocked absolute filesystem $ref "${refValue}".`,
          });
          return { $unresolvedRef: refValue };
        }

        const resolvedTargetFile = path.resolve(currentDir, filePart);
        const loaded = loadLocalFile(resolvedTargetFile, refValue);
        if (!loaded) {
          return { $unresolvedRef: refValue };
        }
        targetDoc = loaded;
        targetFile = resolvedTargetFile;
        canonicalKey = `${resolvedTargetFile}${pointerPart}`;
      }

      if (activeStack.has(canonicalKey) || depth >= maxDepth) {
        addWarning({
          code: "CIRCULAR_REF",
          pointer: refValue,
          message: `Circular or max-depth (${maxDepth}) $ref detected at "${refValue}".`,
        });
        return { $circularRef: refValue };
      }

      const lookup = lookupJsonPointer(targetDoc, pointerPart);
      if (!lookup.found) {
        addWarning({
          code: "UNRESOLVED_REF",
          pointer: refValue,
          message: `Unable to resolve JSON pointer "${refValue}".`,
        });
        return { $unresolvedRef: refValue };
      }

      const nextStack = new Set(activeStack);
      nextStack.add(canonicalKey);

      const resolvedTarget = resolveNode(lookup.value, targetDoc, targetFile, nextStack, depth + 1);

      // Preserve OpenAPI 3.1 sibling properties alongside $ref
      const siblingEntries = Object.entries(node).filter(([k]) => k !== "$ref");
      if (siblingEntries.length > 0 && isPlainRecord(resolvedTarget)) {
        const mergedWithSiblings: Record<string, unknown> = { ...resolvedTarget };
        for (const [k, v] of siblingEntries) {
          mergedWithSiblings[k] = resolveNode(v, currentDoc, currentFile, activeStack, depth);
        }
        return mergedWithSiblings;
      }

      return resolvedTarget;
    }

    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      out[key] = resolveNode(value, currentDoc, currentFile, activeStack, depth);
    }

    if (Array.isArray(out["allOf"])) {
      const flattened = mergeAllOfItems(out["allOf"]);
      const { allOf: _removed, ...rest } = out;
      return mergeAllOfItems([flattened, rest]);
    }

    return out;
  };

  // Resolve only `paths` (referencing the full root document for `#/...` pointers)
  // so unused `components.schemas` never waste CPU or emit false circular warnings.
  const rootVirtualFile = path.join(rootBoundaryDir, "__root_openapi__");
  const resolvedPaths = resolveNode(
    document["paths"],
    document,
    rootVirtualFile,
    new Set<string>(),
    0,
  );
  return {
    document: {
      ...document,
      paths: isPlainRecord(resolvedPaths) ? resolvedPaths : document["paths"],
    },
    warnings,
  };
}
