import { readFile } from "node:fs/promises";
import path from "node:path";
import type { DocFileIndex, DocIndex } from "../types.js";
import { discoverDocFiles, type DiscoverDocsOptions } from "./discovery.js";
import { scanDocContent } from "./scanner.js";

export async function buildDocIndex(
  docsRoot: string,
  options?: DiscoverDocsOptions,
): Promise<DocIndex> {
  const resolvedRoot = path.resolve(docsRoot);
  const { files: discovered, filesSkippedOversized } = await discoverDocFiles(
    resolvedRoot,
    options,
  );

  const fileIndexes: DocFileIndex[] = [];
  let totalSymbols = 0;
  let totalSuppressedSymbols = 0;

  for (const file of discovered) {
    const content = await readFile(file.absolutePath, "utf8");
    const fileIndex = scanDocContent(
      file.relativePath,
      file.absolutePath,
      content,
      file.isLlmsTxt,
      file.isAgentContext,
    );
    fileIndexes.push(fileIndex);
    totalSymbols += fileIndex.symbols.length;
    totalSuppressedSymbols += fileIndex.suppressedSymbols;
  }

  return {
    docsRoot: resolvedRoot,
    filesScanned: fileIndexes.length,
    filesSkippedOversized,
    files: fileIndexes,
    totalSymbols,
    totalSuppressedSymbols,
  };
}
