import type { Dirent, Stats } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import picomatch from "picomatch";

export const DEFAULT_DOC_EXCLUDES: readonly string[] = [
  "**/node_modules/**",
  "**/.git/**",
  "**/dist/**",
  "**/build/**",
  "**/changelog/**",
  "**/changelogs/**",
  "**/blog/**",
  "**/upgrade-guides/**",
  "**/releases/**",
  "**/CHANGELOG.md",
  "**/changelog.md",
];

export const MAX_DOC_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

export interface DiscoveredDocFile {
  readonly absolutePath: string;
  readonly relativePath: string;
  readonly isLlmsTxt: boolean;
  readonly isAgentContext: boolean;
}

export interface DiscoverDocsResult {
  readonly files: readonly DiscoveredDocFile[];
  readonly filesSkippedOversized: number;
}

export interface DiscoverDocsOptions {
  readonly exclude?: readonly string[];
  readonly maxFileBytes?: number;
}

export function toPosixPath(p: string): string {
  return p.replace(/\\/g, "/");
}

const ALLOWED_DOT_DIRS = new Set([".cursor", ".github", ".agents"]);

export function isAgentContextPath(relPosix: string): boolean {
  const lower = relPosix.toLowerCase();
  const base = path.posix.basename(lower);
  if (
    base === "claude.md" ||
    base === "agents.md" ||
    base === ".cursorrules" ||
    base === "skill.md" ||
    base.endsWith(".mdc")
  ) {
    return true;
  }
  return (
    lower === ".github/copilot-instructions.md" ||
    lower.endsWith("/.github/copilot-instructions.md") ||
    /(?:^|\/)\.github\/instructions\/[^/]+\.md$/.test(lower)
  );
}

function shouldTraverseDir(entryName: string): boolean {
  return !entryName.startsWith(".") || ALLOWED_DOT_DIRS.has(entryName.toLowerCase());
}

function isSupportedDocPath(filename: string, relPosix: string): boolean {
  const lowerName = filename.toLowerCase();
  const lowerRel = relPosix.toLowerCase();

  // Inside allowlisted dot-directories, only include recognized agent-context files
  if (lowerRel.startsWith(".github/") || lowerRel.includes("/.github/")) {
    return isAgentContextPath(lowerRel);
  }
  if (lowerRel.startsWith(".cursor/") || lowerRel.includes("/.cursor/")) {
    return (
      /(?:^|\/)\.cursor\/rules\/.+\.(?:mdc|md)$/.test(lowerRel) || lowerName === ".cursorrules"
    );
  }
  if (lowerRel.startsWith(".agents/") || lowerRel.includes("/.agents/")) {
    return /(?:^|\/)\.agents\/skills\/.+\/skill\.md$/.test(lowerRel);
  }

  return (
    lowerName.endsWith(".md") ||
    lowerName.endsWith(".mdx") ||
    lowerName.endsWith(".mdc") ||
    lowerName === "llms.txt" ||
    lowerName === "llms-full.txt" ||
    lowerName === ".cursorrules"
  );
}

function isLlmsTxtFilename(filename: string): boolean {
  const lower = filename.toLowerCase();
  return lower === "llms.txt" || lower === "llms-full.txt";
}

function normalizeExcludePattern(pattern: string): string {
  return toPosixPath(pattern.trim()).replace(/^\.\//, "");
}

export async function discoverDocFiles(
  docsRoot: string,
  options?: DiscoverDocsOptions,
): Promise<DiscoverDocsResult> {
  const resolvedRoot = path.resolve(docsRoot);
  const maxFileBytes = options?.maxFileBytes ?? MAX_DOC_FILE_BYTES;

  let rootStat: Stats;
  try {
    rootStat = await stat(resolvedRoot);
  } catch (err) {
    const nodeErr = err as NodeJS.ErrnoException;
    throw new Error(
      `Documentation directory not found or inaccessible: ${resolvedRoot} (${nodeErr.message})`,
    );
  }

  if (!rootStat.isDirectory()) {
    throw new Error(`Documentation path is not a directory: ${resolvedRoot}`);
  }

  const allPatterns = [
    ...DEFAULT_DOC_EXCLUDES,
    ...(options?.exclude ?? []).map(normalizeExcludePattern).filter(Boolean),
  ];

  const isExcluded = picomatch(allPatterns, { dot: true });
  const visitedDirs = new Set<string>();
  const discovered: DiscoveredDocFile[] = [];
  let filesSkippedOversized = 0;

  const maybeAddFile = (
    fullPath: string,
    entryName: string,
    relPosix: string,
    size: number,
  ): void => {
    if (size > maxFileBytes) {
      filesSkippedOversized += 1;
      return;
    }
    discovered.push({
      absolutePath: fullPath,
      relativePath: relPosix,
      isLlmsTxt: isLlmsTxtFilename(entryName),
      isAgentContext: isAgentContextPath(relPosix),
    });
  };

  const walk = async (currentDir: string): Promise<void> => {
    let canonicalDir: string;
    try {
      canonicalDir = await realpath(currentDir);
    } catch {
      return;
    }

    if (visitedDirs.has(canonicalDir)) {
      return;
    }
    visitedDirs.add(canonicalDir);

    let entries: Dirent[];
    try {
      entries = await readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      const relPosix = toPosixPath(path.relative(resolvedRoot, fullPath));

      if (entry.isDirectory()) {
        if (!shouldTraverseDir(entry.name) || isExcluded(`${relPosix}/`) || isExcluded(relPosix)) {
          continue;
        }
        await walk(fullPath);
      } else if (entry.isSymbolicLink()) {
        let linkStat: Stats;
        try {
          linkStat = await stat(fullPath);
        } catch {
          continue;
        }
        if (linkStat.isDirectory()) {
          if (
            shouldTraverseDir(entry.name) &&
            !isExcluded(`${relPosix}/`) &&
            !isExcluded(relPosix)
          ) {
            await walk(fullPath);
          }
          continue;
        }
        if (
          !linkStat.isFile() ||
          !isSupportedDocPath(entry.name, relPosix) ||
          isExcluded(relPosix)
        ) {
          continue;
        }
        maybeAddFile(fullPath, entry.name, relPosix, linkStat.size);
      } else if (entry.isFile()) {
        if (!isSupportedDocPath(entry.name, relPosix) || isExcluded(relPosix)) {
          continue;
        }

        let fileStat: Stats;
        try {
          fileStat = await stat(fullPath);
        } catch {
          continue;
        }

        maybeAddFile(fullPath, entry.name, relPosix, fileStat.size);
      }
    }
  };

  await walk(resolvedRoot);

  discovered.sort((a, b) =>
    a.relativePath < b.relativePath ? -1 : a.relativePath > b.relativePath ? 1 : 0,
  );

  return {
    files: discovered,
    filesSkippedOversized,
  };
}
