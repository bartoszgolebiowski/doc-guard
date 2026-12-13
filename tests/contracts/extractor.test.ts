import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SpecLoadError } from "../../src/core/contracts/errors.js";
import { extractContractFacts } from "../../src/core/contracts/extractor.js";

const FIXTURES_DIR = path.resolve("tests/fixtures/openapi");

describe("ContractExtractor (SPEC-01 & SPEC-02)", () => {
  it("extracts OpenAPI 3.1 facts with external $ref, allOf flattening, oneOf, circular $ref, servers, and auth overrides", async () => {
    const result = await extractContractFacts(path.join(FIXTURES_DIR, "acme-v31.yaml"));

    expect(result.specVersion).toBe("3.1.0");
    expect(result.servers).toEqual([
      {
        rawUrl: "https://api.acme.com/v2",
        host: "api.acme.com",
        basePath: "/v2",
        isPlaceholderHost: false,
      },
    ]);

    const byKey = new Map(result.facts.map((f) => [f.operationKey, f]));
    expect(Array.from(byKey.keys())).toEqual([
      "DELETE /customers/{id}",
      "GET /categories",
      "GET /customers/search",
      "GET /customers/{id}",
      "GET /health",
      "GET /legacy/invoices",
      "POST /customers",
    ]);

    // POST /customers: request body, OpenAPI 3.1 nullable array type, enum, oneOf, flattened allOf response
    const createCustomer = byKey.get("POST /customers")!;
    expect(createCustomer.auth).toEqual([
      [
        {
          schemeName: "bearerAuth",
          type: "http",
          location: "header",
          headerOrParamName: "Authorization",
          httpScheme: "bearer",
        },
      ],
    ]);

    const reqSchema = createCustomer.requestBodies[0]?.schema;
    expect(reqSchema?.required).toEqual(["email", "plan_tier"]);
    expect(reqSchema?.properties?.["plan_tier"]?.enum).toEqual(["starter", "growth", "enterprise"]);
    expect(reqSchema?.properties?.["nickname"]?.types).toEqual(["string"]);
    expect(reqSchema?.properties?.["nickname"]?.nullable).toBe(true);
    expect(reqSchema?.properties?.["billing_target"]?.oneOf).toHaveLength(2);

    // Flattened allOf + external $ref response schema + const -> enum
    const resp201 = createCustomer.responses.find((r) => r.statusCode === "201");
    const customerSchema = resp201?.schemaByContentType?.["application/json"];
    expect(customerSchema?.required).toEqual(["created_at", "email", "id"]);
    expect(customerSchema?.properties?.["created_at"]?.format).toBe("date-time");
    expect(customerSchema?.properties?.["updated_at"]?.nullable).toBe(true);
    expect(customerSchema?.properties?.["status"]?.enum).toEqual(["active"]);

    // Path-level inherited parameter on GET /customers/{id}
    const getCustomer = byKey.get("GET /customers/{id}")!;
    expect(getCustomer.parameters).toEqual([
      {
        name: "id",
        in: "path",
        required: true,
        deprecated: false,
        schema: { types: ["string"], nullable: false },
      },
    ]);

    // security: [] overrides root security -> explicitly public
    const health = byKey.get("GET /health")!;
    expect(health.auth).toEqual([]);

    // deprecated flag
    const legacy = byKey.get("GET /legacy/invoices")!;
    expect(legacy.deprecated).toBe(true);

    // Circular $ref warning without crashing
    expect(result.warnings.some((w) => w.code === "CIRCULAR_REF")).toBe(true);

    // SPEC-02: Zero prose descriptions/summaries leak into extracted ContractFact objects
    const serialized = JSON.stringify(result.facts);
    expect(serialized).not.toContain("Prose that must be stripped");
    expect(serialized).not.toContain("Creates a customer record");
    expect(serialized).not.toContain("Customer email address");
  });

  it("fails fast with SpecLoadError(UNSUPPORTED_VERSION) on Swagger 2.0", async () => {
    await expect(
      extractContractFacts(path.join(FIXTURES_DIR, "swagger-v2.json")),
    ).rejects.toSatisfy((err: unknown) => {
      return err instanceof SpecLoadError && err.code === "UNSUPPORTED_VERSION";
    });
  });

  it("fails fast with SpecLoadError(FILE_NOT_FOUND) when spec file is missing", async () => {
    await expect(
      extractContractFacts(path.join(FIXTURES_DIR, "does-not-exist.yaml")),
    ).rejects.toSatisfy((err: unknown) => {
      return err instanceof SpecLoadError && err.code === "FILE_NOT_FOUND";
    });
  });

  it("blocks remote http(s) $refs, path-traversal $refs, and surfaces unresolved $refs as warnings", async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "docguard-spec-"));
    try {
      const specPath = path.join(tmpDir, "edge-refs.yaml");
      writeFileSync(
        specPath,
        [
          'openapi: "3.0.3"',
          "info: { title: Edge, version: '1.0' }",
          "servers:",
          "  - url: https://{env}.acme.com/{version}",
          "    variables:",
          "      env: { default: api }",
          "      version: { default: v3 }",
          "paths:",
          "  /items:",
          "    get:",
          "      responses:",
          '        "200":',
          "          description: OK",
          "          content:",
          "            application/json:",
          "              schema:",
          "                type: object",
          "                properties:",
          "                  remote:",
          '                    $ref: "https://evil.example.org/schema.yaml#/Item"',
          "                  traversal:",
          '                    $ref: "../../etc/passwd#/Root"',
          "                  missing:",
          '                    $ref: "#/components/schemas/DoesNotExist"',
          "                  nullable30:",
          "                    type: string",
          "                    nullable: true",
        ].join("\n"),
        "utf8",
      );

      const result = await extractContractFacts(specPath);
      expect(result.servers[0]).toEqual({
        rawUrl: "https://{env}.acme.com/{version}",
        host: "api.acme.com",
        basePath: "/v3",
        isPlaceholderHost: false,
      });

      const codes = result.warnings.map((w) => w.code);
      expect(codes).toContain("BLOCKED_REMOTE_REF");
      expect(codes).toContain("BLOCKED_PATH_TRAVERSAL_REF");
      expect(codes).toContain("UNRESOLVED_REF");

      const itemProps =
        result.facts[0]?.responses[0]?.schemaByContentType?.["application/json"]?.properties;
      expect(itemProps?.["nullable30"]?.nullable).toBe(true);
      expect(itemProps?.["nullable30"]?.types).toEqual(["string"]);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("handles URI-encoded $ref pointers, blocks file:// URIs, avoids cross-file #/ collisions, and ignores unused circular components", async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "docguard-iter1-"));
    try {
      writeFileSync(
        path.join(tmpDir, "ext.yaml"),
        [
          "components:",
          "  schemas:",
          "    Shared:",
          "      type: object",
          "      properties:",
          "        code: { type: integer }",
          "    Envelope:",
          "      $ref: '#/components/schemas/Shared'",
        ].join("\n"),
        "utf8",
      );
      const specPath = path.join(tmpDir, "spec.yaml");
      writeFileSync(
        specPath,
        [
          'openapi: "3.1.0"',
          "info: { title: Iter1, version: '1.0' }",
          "paths:",
          "  /users:",
          "    get:",
          "      responses:",
          '        "200":',
          "          description: OK",
          "          content:",
          "            application/json:",
          "              schema:",
          "                type: object",
          "                properties:",
          "                  profile:",
          '                    $ref: "#/components/schemas/User%20Profile"',
          "                  shared:",
          '                    $ref: "#/components/schemas/Shared"',
          "                  fileRef:",
          '                    $ref: "file:///etc/passwd"',
          "components:",
          "  schemas:",
          "    User Profile:",
          "      type: object",
          "      properties:",
          "        name: { type: string }",
          "    Shared:",
          "      $ref: './ext.yaml#/components/schemas/Envelope'",
          "    UnusedCycle:",
          "      type: object",
          "      properties:",
          "        self:",
          '          $ref: "#/components/schemas/UnusedCycle"',
        ].join("\n"),
        "utf8",
      );

      const result = await extractContractFacts(specPath);
      const props =
        result.facts[0]?.responses[0]?.schemaByContentType?.["application/json"]?.properties;

      // URI-encoded %20 pointer resolved
      expect(props?.["profile"]?.properties?.["name"]?.types).toEqual(["string"]);
      // Cross-file same-pointer name (#/components/schemas/Shared in root -> ext.yaml -> #/components/schemas/Shared in ext.yaml) resolved without false cycle
      expect(props?.["shared"]?.properties?.["code"]?.types).toEqual(["integer"]);
      // file:// URI blocked
      expect(
        result.warnings.some(
          (w) => w.code === "BLOCKED_PATH_TRAVERSAL_REF" && w.pointer === "file:///etc/passwd",
        ),
      ).toBe(true);
      // UnusedCycle in components did NOT emit false CIRCULAR_REF warning
      expect(result.warnings.some((w) => w.code === "CIRCULAR_REF")).toBe(false);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
