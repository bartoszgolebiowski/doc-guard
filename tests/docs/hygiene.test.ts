import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildDocIndex, scanDocContent } from "../../src/core/index.js";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "docguard-hygiene-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe("Phase 3.1 HYGN-01: Inline Suppressions", () => {
  it("suppresses prose next-line, fenced code blocks after ignore-next-line, ignore-start/end blocks, and inline code comments", () => {
    const md = [
      "# API Guide",
      "",
      "<!-- docguard-ignore-next-line intentional legacy path -->",
      "Use `GET /v1/legacy-items` for old clients.",
      "",
      "<!-- docguard-ignore-next-line -->",
      "",
      "```bash",
      "curl -X POST https://api.acme.dev/v1/suppressed-block \\",
      '  -d \'{"name":"demo"}\'',
      "```",
      "",
      "<!-- docguard-ignore-start -->",
      "Old endpoint `DELETE /v1/ignored-range`.",
      "<!-- docguard-ignore-end -->",
      "",
      "```bash",
      "# docguard-ignore-next-line",
      "curl -X PUT https://api.acme.dev/v1/suppressed-inline-next",
      "curl -X DELETE https://api.acme.dev/v1/suppressed-same-line # docguard-ignore",
      "curl -X POST https://api.acme.dev/v1/kept-endpoint",
      "```",
    ].join("\n");

    const indexed = scanDocContent("guide.md", "/tmp/guide.md", md, false, false);
    expect(indexed.suppressedSymbols).toBeGreaterThanOrEqual(5);
    expect(indexed.symbols.map((s) => s.rawUrlOrPath)).toEqual([
      "https://api.acme.dev/v1/kept-endpoint",
    ]);
  });
});

describe("Phase 3.1 HYGN-02: Agent Context File Discovery", () => {
  it("discovers CLAUDE.md, AGENTS.md, .cursorrules, .cursor/rules/*.mdc, and .github/copilot-instructions.md while ignoring dot-dir noise", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, ".cursor", "rules"), { recursive: true });
    await mkdir(path.join(root, ".github", "ISSUE_TEMPLATE"), { recursive: true });
    await mkdir(path.join(root, ".agents", "skills", "api-helper"), { recursive: true });
    await mkdir(path.join(root, ".agents", "gsd-core"), { recursive: true });
    await mkdir(path.join(root, ".vscode"), { recursive: true });

    await writeFile(path.join(root, "CLAUDE.md"), "Call `POST /v1/customers`.\n", "utf8");
    await writeFile(path.join(root, "AGENTS.md"), "Call `GET /v1/customers`.\n", "utf8");
    await writeFile(path.join(root, ".cursorrules"), "Always use `POST /v1/orders`.\n", "utf8");
    await writeFile(
      path.join(root, ".cursor", "rules", "api.mdc"),
      "Use `PATCH /v1/orders/{id}`.\n",
      "utf8",
    );
    await writeFile(
      path.join(root, ".github", "copilot-instructions.md"),
      "Use `DELETE /v1/orders/{id}`.\n",
      "utf8",
    );
    await writeFile(
      path.join(root, ".github", "ISSUE_TEMPLATE", "bug.md"),
      "Noise `GET /v1/template`.\n",
      "utf8",
    );
    await writeFile(
      path.join(root, ".agents", "skills", "api-helper", "SKILL.md"),
      "Use `GET /v1/health`.\n",
      "utf8",
    );
    await writeFile(
      path.join(root, ".agents", "gsd-core", "internal.md"),
      "Noise `GET /v1/internal`.\n",
      "utf8",
    );
    await writeFile(path.join(root, ".vscode", "notes.md"), "Noise `GET /v1/vscode`.\n", "utf8");

    const index = await buildDocIndex(root);
    const relPaths = index.files.map((f) => f.relativePath);

    expect(relPaths).toEqual([
      ".agents/skills/api-helper/SKILL.md",
      ".cursor/rules/api.mdc",
      ".cursorrules",
      ".github/copilot-instructions.md",
      "AGENTS.md",
      "CLAUDE.md",
    ]);
    expect(index.files.every((f) => f.isAgentContext)).toBe(true);
    expect(index.files.every((f) => !f.isLlmsTxt)).toBe(true);
  });
});
