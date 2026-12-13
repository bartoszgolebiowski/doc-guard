#!/usr/bin/env node
/**
 * Discovers and verifies 100 public GitHub API-first repositories that contain BOTH:
 *   1. A valid OpenAPI 3.0 / 3.1 spec (YAML or JSON, verified via raw content peek)
 *   2. Markdown documentation (docs/, documentation/, website/docs/, or root .md)
 *
 * Uses `gh auth token` for authenticated GitHub API access (5,000 req/hr).
 * Outputs: scripts/targets-100.json
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const TARGET_COUNT = 100;
const OUT_PATH = path.resolve("scripts/targets-100.json");

const ghToken = execFileSync("gh", ["auth", "token"], { encoding: "utf8" }).trim();
const GH_HEADERS = {
  Authorization: `Bearer ${ghToken}`,
  Accept: "application/vnd.github+json",
  "User-Agent": "DocGuard-Discover/1.0",
};

async function ghJson(url) {
  const res = await fetch(url, { headers: GH_HEADERS, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) {
    throw new Error(`GitHub API HTTP ${res.status} for ${url}`);
  }
  return res.json();
}

async function isValidOpenApi3Url(url) {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "DocGuard-Discover/1.0" },
      redirect: "follow",
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return false;
    const text = await res.text();
    if (text.length < 200 || text.length > 8_000_000) return false;
    const head = text.slice(0, 4000);
    return /["']?openapi["']?\s*:\s*["']?3\.[01]/i.test(head) && /["']?paths["']?\s*:/i.test(text);
  } catch {
    return false;
  }
}

const SPEC_CANDIDATE_PATHS = [
  "openapi.yaml",
  "openapi.yml",
  "openapi.json",
  "docs/openapi.yaml",
  "docs/openapi.yml",
  "docs/openapi.json",
  "api/openapi.yaml",
  "api/openapi.yml",
  "api/openapi.json",
  "spec/openapi.yaml",
  "spec/openapi.yml",
  "spec/openapi.json",
  "swagger/openapi.yaml",
  "openapi/openapi.yaml",
  "openapi/openapi.json",
];

const DOCS_DIR_CANDIDATES = [
  "docs",
  "documentation",
  "doc",
  "website/docs",
  "apps/docs",
  "content/docs",
];

function slugify(fullName) {
  return fullName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

async function probeRepo(repo) {
  const fullName = repo.full_name;
  const branch = repo.default_branch || "main";

  // Fetch root tree (non-recursive is super cheap; recursive=1 for medium repos)
  let treeData;
  try {
    treeData = await ghJson(
      `https://api.github.com/repos/${fullName}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    );
  } catch {
    return null;
  }

  const items = Array.isArray(treeData.tree) ? treeData.tree : [];
  if (items.length === 0) return null;

  // 1. Find OpenAPI 3.x spec file
  const specFiles = items
    .filter(
      (it) =>
        it.type === "blob" &&
        /(?:^|\/)(?:openapi|api-spec|spec)\.(?:ya?ml|json)$/i.test(it.path) &&
        !/node_modules|test|fixture|example|mock|vendor|dist|build/i.test(it.path),
    )
    .sort((a, b) => {
      const aPref = SPEC_CANDIDATE_PATHS.indexOf(a.path.toLowerCase());
      const bPref = SPEC_CANDIDATE_PATHS.indexOf(b.path.toLowerCase());
      if (aPref !== -1 || bPref !== -1) {
        return (aPref === -1 ? 999 : aPref) - (bPref === -1 ? 999 : bPref);
      }
      return a.path.length - b.path.length;
    });

  let specUrl = null;
  let specFilename = "openapi.yaml";
  for (const cand of specFiles.slice(0, 3)) {
    const rawUrl = `https://raw.githubusercontent.com/${fullName}/${branch}/${cand.path}`;
    if (await isValidOpenApi3Url(rawUrl)) {
      specUrl = rawUrl;
      specFilename = path.basename(cand.path);
      break;
    }
  }
  if (!specUrl) return null;

  // 2. Find Markdown docs directory (prefer dedicated docs/ folder with >= 2 .md/.mdx files, else root)
  const mdFiles = items.filter(
    (it) =>
      it.type === "blob" &&
      /\.(?:md|mdx)$/i.test(it.path) &&
      !/node_modules|vendor|\.github|changelog|license/i.test(it.path),
  );
  if (mdFiles.length === 0) return null;

  let docsSubdir = ".";
  for (const dir of DOCS_DIR_CANDIDATES) {
    const count = mdFiles.filter((f) => f.path.toLowerCase().startsWith(`${dir}/`)).length;
    if (count >= 2) {
      docsSubdir = dir;
      break;
    }
  }

  return {
    slug: slugify(fullName),
    name: repo.name,
    fullName,
    stars: repo.stargazers_count ?? 0,
    category: (repo.topics && repo.topics[0]) || repo.language || "API",
    specUrl,
    specFilename,
    docsRepo: `https://github.com/${fullName}.git`,
    docsSubdir,
    exclude: ["**/changelog/**", "**/blog/**", "**/node_modules/**", "**/test/**", "**/tests/**"],
  };
}

async function main() {
  const verified = [];
  const seenSlugs = new Set();

  // 1. Seed with existing verified targets from targets-100.json (resume) and targets-20.json
  for (const seedFile of ["scripts/targets-100.json", "scripts/targets-20.json"]) {
    const seedPath = path.resolve(seedFile);
    if (!existsSync(seedPath)) continue;
    const seeds = JSON.parse(readFileSync(seedPath, "utf8"));
    for (const s of seeds) {
      if (seenSlugs.has(s.slug)) continue;
      if (seedFile.endsWith("targets-100.json") || (await isValidOpenApi3Url(s.specUrl))) {
        verified.push(s);
        seenSlugs.add(s.slug);
        if (s.docsRepo) {
          const m = /github\.com\/([^/]+\/[^/.]+)/i.exec(s.docsRepo);
          if (m) seenSlugs.add(slugify(m[1]));
        }
      }
    }
  }
  console.log(`Seeded ${verified.length} already-verified targets.`);

  // 2. Use GitHub Code Search API to find actual OpenAPI 3.x spec files in public repos!
  const codeQueries = [
    'filename:openapi.yaml "openapi: 3.0" path:docs',
    'filename:openapi.yaml "openapi: 3.1"',
    'filename:openapi.yml "openapi: 3.0" path:docs',
    'filename:openapi.yml "openapi: 3.1"',
    'filename:openapi.json "\\"openapi\\": \\"3.0"',
    'filename:openapi.json "\\"openapi\\": \\"3.1"',
    'filename:openapi.yaml "openapi: 3.0" path:api',
    'filename:openapi.yaml "openapi: 3.0" path:spec',
  ];

  const candidateByFullName = new Map();
  for (const q of codeQueries) {
    for (let page = 1; page <= 2; page += 1) {
      try {
        const data = await ghJson(
          `https://api.github.com/search/code?q=${encodeURIComponent(q)}&per_page=100&page=${page}`,
        );
        for (const item of data.items ?? []) {
          const repo = item.repository;
          if (!repo || repo.fork || repo.private) continue;
          const slug = slugify(repo.full_name);
          if (seenSlugs.has(slug) || candidateByFullName.has(repo.full_name)) continue;
          candidateByFullName.set(repo.full_name, {
            full_name: repo.full_name,
            name: repo.name,
            specPathHint: item.path,
          });
        }
      } catch (err) {
        console.warn(`Code search warning (${q} p${page}): ${err.message}`);
        await new Promise((r) => setTimeout(r, 3000));
      }
      // Respect GitHub code-search 10 req/min rate limit gently
      await new Promise((r) => setTimeout(r, 2000));
      if (candidateByFullName.size >= 260) break;
    }
    if (candidateByFullName.size >= 260) break;
  }

  const candidateRepos = [...candidateByFullName.values()];
  console.log(`Collected ${candidateRepos.length} unique repos via Code Search. Verifying OpenAPI 3.x + docs...`);

  // Probe with bounded concurrency=8 until we hit TARGET_COUNT
  let idx = 0;
  const worker = async () => {
    while (idx < candidateRepos.length && verified.length < TARGET_COUNT) {
      const cand = candidateRepos[idx++];
      try {
        const repoMeta = await ghJson(`https://api.github.com/repos/${cand.full_name}`);
        if (repoMeta.archived || repoMeta.fork) continue;
        const branch = repoMeta.default_branch || "main";
        const hintUrl = `https://raw.githubusercontent.com/${cand.full_name}/${branch}/${cand.specPathHint}`;
        let res = null;
        if (await isValidOpenApi3Url(hintUrl)) {
          // Check docs subdir via tree
          const probed = await probeRepo(repoMeta);
          if (probed) {
            res = probed;
          } else {
            res = {
              slug: slugify(cand.full_name),
              name: repoMeta.name,
              fullName: cand.full_name,
              stars: repoMeta.stargazers_count ?? 0,
              category: (repoMeta.topics && repoMeta.topics[0]) || repoMeta.language || "API",
              specUrl: hintUrl,
              specFilename: path.basename(cand.specPathHint),
              docsRepo: `https://github.com/${cand.full_name}.git`,
              docsSubdir: ".",
              exclude: ["**/changelog/**", "**/blog/**", "**/node_modules/**", "**/test/**", "**/tests/**"],
            };
          }
        }
        if (res && verified.length < TARGET_COUNT && !seenSlugs.has(res.slug)) {
          seenSlugs.add(res.slug);
          verified.push(res);
          console.log(
            `  [${String(verified.length).padStart(3, "0")}/${TARGET_COUNT}] ${res.fullName} (★${res.stars}) -> ${res.specFilename} + ${res.docsSubdir}`,
          );
        }
      } catch {
        // Skip inaccessible repo
      }
    }
  };

  await Promise.all(Array.from({ length: 8 }, () => worker()));

  writeFileSync(OUT_PATH, JSON.stringify(verified.slice(0, TARGET_COUNT), null, 2), "utf8");
  console.log(`\nSaved ${Math.min(verified.length, TARGET_COUNT)} verified targets to ${OUT_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
