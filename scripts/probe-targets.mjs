import { readFileSync } from "node:fs";

const file = process.argv[2] || "scripts/targets-20.json";
const targets = JSON.parse(readFileSync(file, "utf8"));

const rows = await Promise.all(
  targets.map(async (t) => {
    try {
      const r = await fetch(t.specUrl, {
        method: "GET",
        redirect: "follow",
        signal: AbortSignal.timeout(15_000),
        headers: { "User-Agent": "DocGuard/1.0" },
      });
      const text = r.ok ? await r.text() : "";
      const head = text.slice(0, 300);
      const isOas3 = /openapi["']?\s*:\s*["']?3\.[01]/i.test(head) || text.slice(0, 2000).includes('"openapi"');
      let llmsOk = t.docsRepo ? "git" : "-";
      if (t.llmsTxtUrl) {
        try {
          const lr = await fetch(t.llmsTxtUrl, {
            method: "HEAD",
            redirect: "follow",
            signal: AbortSignal.timeout(8_000),
          });
          llmsOk = String(lr.status);
        } catch {
          llmsOk = "ERR";
        }
      }
      return { slug: t.slug, specStatus: r.status, oas3: isOas3, kb: Math.round(text.length / 1024), docs: llmsOk };
    } catch (e) {
      return { slug: t.slug, specStatus: "ERR", oas3: false, kb: 0, docs: "-" };
    }
  }),
);

console.table(rows);
