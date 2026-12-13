import { defineConfig } from "vitepress";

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
    ],
    sidebar: [
      {
        text: "Introduction",
        items: [
          { text: "Overview", link: "/" },
          { text: "Getting Started", link: "/getting-started" },
          { text: "GitHub Action (CI Gate)", link: "/github-action" },
          { text: "How It Works", link: "/how-it-works" },
          { text: "Real-World Bugs Caught", link: "/examples" },
        ],
      },
      {
        text: "Reference",
        items: [
          { text: "CLI Reference", link: "/cli-reference" },
          { text: "Programmatic Core API", link: "/api-reference" },
        ],
      },
    ],
    footer: {
      message:
        "Zero Code Retention · BYOK Inference · Built for API-first Engineering & DevRel teams.",
      copyright:
        'Interested in connecting DocGuard to your CI/CD pipelines? Reach out at <a href="mailto:bartosz.golebiowski24@gmail.com">bartosz.golebiowski24@gmail.com</a>',
    },
  },
});
