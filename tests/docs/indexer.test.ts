import path from "node:path";
import { describe, expect, it } from "vitest";
import { toPosixPath } from "../../src/core/docs/discovery.js";
import { buildDocIndex } from "../../src/core/docs/indexer.js";
import { scanDocContent } from "../../src/core/docs/scanner.js";

const DOCS_FIXTURES = path.resolve("tests/fixtures/docs");

describe("DocIndexer (DISC-01 & DISC-02)", () => {
  it("discovers .md, .mdx, and llms.txt while excluding default noise dirs (changelog)", async () => {
    const index = await buildDocIndex(DOCS_FIXTURES);
    const paths = index.files.map((f) => f.relativePath);

    expect(paths).toContain("guides/customers.mdx");
    expect(paths).toContain("llms.txt");
    expect(paths).toContain("v1/legacy.md");
    expect(paths).not.toContain("changelog/2025-01.md");

    const llms = index.files.find((f) => f.relativePath === "llms.txt")!;
    expect(llms.isLlmsTxt).toBe(true);
  });

  it("honors repeatable --exclude globs (including Windows-style backslash normalization)", async () => {
    const index = await buildDocIndex(DOCS_FIXTURES, { exclude: ["v1\\**"] });
    const paths = index.files.map((f) => f.relativePath);

    expect(paths).not.toContain("v1/legacy.md");
    expect(paths).toContain("guides/customers.mdx");
    expect(toPosixPath("a\\b\\c.mdx")).toBe("a/b/c.mdx");
  });

  it("parses Mintlify MDX with frontmatter and JSX safely with exact 1-based line spans", async () => {
    const index = await buildDocIndex(DOCS_FIXTURES, { exclude: ["v1/**"] });
    const customersDoc = index.files.find((f) => f.relativePath === "guides/customers.mdx")!;

    const curlSymbols = customersDoc.symbols.filter((s) => s.kind === "CURL");
    expect(curlSymbols).toHaveLength(2);

    // First curl: implicit POST from -d, multi-line JSON keys extracted
    const createCurl = curlSymbols[0]!;
    expect(createCurl.method).toBe("POST");
    expect(createCurl.rawUrlOrPath).toBe("https://api.acme.com/v2/customers");
    expect(createCurl.jsonKeys).toEqual(["email", "plan_tier"]);
    expect(createCurl.startLine).toBe(16);
    expect(createCurl.endLine).toBe(22);

    // Second curl: GET with concrete placeholder cus_123
    const getCurl = curlSymbols[1]!;
    expect(getCurl.method).toBe("GET");
    expect(getCurl.rawUrlOrPath).toBe("https://api.acme.com/v2/customers/cus_123");
    expect(getCurl.startLine).toBe(26);
    expect(getCurl.endLine).toBe(27);

    // Inline ref: DELETE /v2/customers/:id on exact line 31, and no false symbols from read/write or CI/CD
    const inlineRefs = customersDoc.symbols.filter((s) => s.kind === "INLINE_REF");
    expect(inlineRefs).toHaveLength(1);
    expect(inlineRefs[0]?.method).toBe("DELETE");
    expect(inlineRefs[0]?.rawUrlOrPath).toBe("/v2/customers/:id");
    expect(inlineRefs[0]?.startLine).toBe(31);
  });

  it("handles curl -G -d as GET, template-literal fetch/axios URLs, and Markdown tables", () => {
    const md = [
      "# Endpoints",
      "| Method | Path |",
      "| --- | --- |",
      "| `POST` | `/v2/customers` |",
      "| **DELETE** | `/v2/customers/{id}` |",
      "",
      "```bash",
      "curl -G https://api.acme.com/v2/customers/search -d q=ada -d limit=10",
      "```",
      "",
      "```ts",
      "await fetch(`${BASE_URL}/v2/customers`, { method: 'POST' });",
      "await axios.get(`${API_HOST}/v2/customers/cus_123`);",
      "```",
    ].join("\n");

    const indexed = scanDocContent("endpoints.md", "/abs/endpoints.md", md, false);
    const curl = indexed.symbols.find((s) => s.kind === "CURL")!;
    expect(curl.method).toBe("GET");
    expect(curl.rawUrlOrPath).toBe("https://api.acme.com/v2/customers/search");

    const inlineRefs = indexed.symbols.filter((s) => s.kind === "INLINE_REF");
    expect(inlineRefs.map((s) => `${s.method} ${s.rawUrlOrPath}`)).toEqual([
      "POST /v2/customers",
      "DELETE /v2/customers/{id}",
    ]);

    const httpClients = indexed.symbols.filter((s) => s.kind === "HTTP_CLIENT");
    expect(httpClients.map((s) => `${s.method} ${s.rawUrlOrPath}`)).toEqual([
      "POST ${BASE_URL}/v2/customers",
      "GET ${API_HOST}/v2/customers/cus_123",
    ]);
  });
});
