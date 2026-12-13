#!/usr/bin/env node
/**
 * Snapshots the current docs/ pages into docs/versions/<version>/ and updates
 * docs/.vitepress/versions.json so VitePress renders a version selector dropdown
 * and isolated per-version sidebars.
 *
 * Usage:
 *   npm run docs:version -- v1.0.0
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

const DOC_PAGES = [
  "index.md",
  "getting-started.md",
  "github-action.md",
  "how-it-works.md",
  "cli-reference.md",
  "api-reference.md",
  "examples.md",
];

const INTERNAL_ROUTES = [
  "/getting-started",
  "/github-action",
  "/how-it-works",
  "/cli-reference",
  "/api-reference",
  "/examples",
];

const repoRoot = process.cwd();
const pkg = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8"));
const rawArg = process.argv[2]?.trim();
const versionTag = rawArg ? (rawArg.startsWith("v") ? rawArg : `v${rawArg}`) : `v${pkg.version}`;

if (!/^v\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/.test(versionTag)) {
  console.error(`Invalid version tag "${versionTag}". Expected semver like v1.0.0.`);
  process.exit(1);
}

const docsRoot = path.join(repoRoot, "docs");
const targetDir = path.join(docsRoot, "versions", versionTag);
mkdirSync(targetDir, { recursive: true });

function rewriteLinksForVersion(content, tag) {
  let out = content;
  for (const route of INTERNAL_ROUTES) {
    // Rewrite YAML frontmatter links (`link: /getting-started`) and markdown links (`](/getting-started)`)
    out = out.replaceAll(`link: ${route}`, `link: /versions/${tag}${route}`);
    out = out.replaceAll(`](${route})`, `](/versions/${tag}${route})`);
  }
  return out;
}

function addArchiveBanner(content, tag, isHome) {
  const banner = [
    `::: info Snapshot Documentation (${tag})`,
    `You are viewing the archived documentation snapshot for **${tag}**. [Switch to the latest documentation →](/)`,
    ":::",
    "",
  ].join("\n");

  if (isHome) {
    // Insert after YAML frontmatter closing `---`
    const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(content);
    if (match) {
      const idx = match[0].length;
      return `${content.slice(0, idx)}\n${banner}${content.slice(idx)}`;
    }
    return `${banner}${content}`;
  }
  return `${banner}${content}`;
}

for (const file of DOC_PAGES) {
  const srcPath = path.join(docsRoot, file);
  if (!existsSync(srcPath)) {
    continue;
  }
  const raw = readFileSync(srcPath, "utf8");
  const rewritten = rewriteLinksForVersion(raw, versionTag);
  const withBanner = addArchiveBanner(rewritten, versionTag, file === "index.md");
  writeFileSync(path.join(targetDir, file), withBanner, "utf8");
}

const versionsManifestPath = path.join(docsRoot, ".vitepress", "versions.json");
let manifest = { current: `v${pkg.version}`, archived: [] };
if (existsSync(versionsManifestPath)) {
  try {
    manifest = JSON.parse(readFileSync(versionsManifestPath, "utf8"));
  } catch {
    manifest = { current: `v${pkg.version}`, archived: [] };
  }
}

manifest.current = `v${pkg.version}`;
const archivedSet = new Set([versionTag, ...(Array.isArray(manifest.archived) ? manifest.archived : [])]);
manifest.archived = [...archivedSet];

writeFileSync(versionsManifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log(`Snapshotted docs for ${versionTag} -> docs/versions/${versionTag}/`);
console.log(`Updated docs/.vitepress/versions.json (${manifest.archived.length} archived version(s))`);
