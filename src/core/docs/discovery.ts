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

function isSupportedDocFilename(filename: string): boolean {
  const lower = filename.toLowerCase();
  return (
    lower.endsWith(".md") ||
    lower.endsWith(".mdx") ||
    lower === "llms.txt" ||
    lower === "llms-full.txt"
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
        if (isExcluded(`${relPosix}/`) || isExcluded(relPosix)) {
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
          if (!isExcluded(`${relPosix}/`) && !isExcluded(relPosix)) {
            await walk(fullPath);
          }
          continue;
        }
        if (!linkStat.isFile() || !isSupportedDocFilename(entry.name) || isExcluded(relPosix)) {
          continue;
        }
        if (linkStat.size > maxFileBytes) {
          filesSkippedOversized += 1;
          continue;
        }
        discovered.push({
          absolutePath: fullPath,
          relativePath: relPosix,
          isLlmsTxt: isLlmsTxtFilename(entry.name),
        });
      } else if (entry.isFile()) {
        if (!isSupportedDocFilename(entry.name) || isExcluded(relPosix)) {
          continue;
        }

        let fileStat: Stats;
        try {
          fileStat = await stat(fullPath);
        } catch {
          continue;
        }

        if (fileStat.size > maxFileBytes) {
          filesSkippedOversized += 1;
          continue;
        }

        discovered.push({
          absolutePath: fullPath,
          relativePath: relPosix,
          isLlmsTxt: isLlmsTxtFilename(entry.name),
        });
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
