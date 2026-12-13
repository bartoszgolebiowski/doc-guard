import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { defineConfig, type DefaultTheme } from "vitepress";

interface DocsVersionsManifest {
  readonly current: string;
  readonly archived: readonly string[];
}

function loadVersionsManifest(): DocsVersionsManifest {
  const manifestPath = path.resolve(import.meta.dirname, "versions.json");
  if (!existsSync(manifestPath)) {
    return { current: "v1.0.0", archived: [] };
  }
  try {
    return JSON.parse(readFileSync(manifestPath, "utf8")) as DocsVersionsManifest;
  } catch {
    return { current: "v1.0.0", archived: [] };
  }
}

function buildSidebar(prefix: string): DefaultTheme.SidebarItem[] {
  const p = prefix === "/" ? "" : prefix.replace(/\/$/, "");
  return [
    {
      text: "Introduction",
      items: [
        { text: "Overview", link: `${p}/` },
        { text: "Getting Started", link: `${p}/getting-started` },
        { text: "GitHub Action (CI Gate)", link: `${p}/github-action` },
        { text: "How It Works", link: `${p}/how-it-works` },
        { text: "Real-World Bugs Caught", link: `${p}/examples` },
      ],
    },
    {
      text: "Reference",
      items: [
        { text: "CLI Reference", link: `${p}/cli-reference` },
        { text: "Programmatic Core API", link: `${p}/api-reference` },
      ],
    },
  ];
}

const versions = loadVersionsManifest();

const versionNavItems: DefaultTheme.NavItemWithLink[] = [
  { text: `${versions.current} (Latest)`, link: "/" },
  ...versions.archived.map((tag) => ({
    text: `${tag} (Snapshot)`,
    link: `/versions/${tag}/`,
  })),
  {
    text: "Changelog",
    link: "https://github.com/bartoszgolebiowski/doc-guard/blob/main/CHANGELOG.md",
  },
];

const sidebar: DefaultTheme.SidebarMulti = {
  "/": buildSidebar("/"),
};
for (const tag of versions.archived) {
  sidebar[`/versions/${tag}/`] = buildSidebar(`/versions/${tag}`);
}

export default defineConfig({
  base: "/doc-guard/",
  title: "DocGuard",
  description:
    "Deterministic-plus-agentic OpenAPI documentation truth linter. Catch hard contradictions across .md, .mdx, llms.txt, and coding-agent context files with zero config.",
  srcExclude: ["prd/**"],
  cleanUrls: true,
  themeConfig: {
    siteTitle: "DocGuard",
    search: {
      provider: "local",
    },
    nav: [
      { text: "Getting Started", link: "/getting-started" },
      { text: "GitHub Action", link: "/github-action" },
      { text: "How It Works", link: "/how-it-works" },
      { text: "CLI Reference", link: "/cli-reference" },
      { text: "Core API", link: "/api-reference" },
      { text: "Real Bugs Caught", link: "/examples" },
      {
        text: versions.current,
        items: versionNavItems,
      },
    ],
    sidebar,
    footer: {
      message:
        "Zero Code Retention · BYOK Inference · Built for API-first Engineering & DevRel teams.",
      copyright:
        'Interested in connecting DocGuard to your CI/CD pipelines? Reach out at <a href="mailto:bartosz.golebiowski24@gmail.com">bartosz.golebiowski24@gmail.com</a>',
    },
  },
});
