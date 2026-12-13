import { readFile } from "node:fs/promises";
import path from "node:path";
import YAML from "yaml";
import { SpecLoadError } from "./errors.js";

export interface LoadedOpenApiSpec {
  readonly document: Record<string, unknown>;
  readonly specVersion: string;
  readonly specDir: string;
  readonly specPath: string;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function loadOpenApiSpec(specPath: string): Promise<LoadedOpenApiSpec> {
  const resolvedPath = path.resolve(specPath);

  let raw: string;
  try {
    raw = await readFile(resolvedPath, "utf8");
  } catch (err) {
    const nodeErr = err as NodeJS.ErrnoException;
    if (nodeErr.code === "ENOENT") {
      throw new SpecLoadError(
        "FILE_NOT_FOUND",
        resolvedPath,
        `OpenAPI specification file not found: ${resolvedPath}`,
      );
    }
    throw new SpecLoadError(
      "PARSE_ERROR",
      resolvedPath,
      `Failed to read OpenAPI specification at ${resolvedPath}: ${nodeErr.message}`,
    );
  }

  let parsed: unknown;
  try {
    parsed = YAML.parse(raw, { maxAliasCount: 10_000 });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new SpecLoadError(
      "PARSE_ERROR",
      resolvedPath,
      `Malformed YAML/JSON in OpenAPI specification ${resolvedPath}: ${message}`,
    );
  }

  if (!isPlainRecord(parsed)) {
    throw new SpecLoadError(
      "INVALID_SPEC",
      resolvedPath,
      `OpenAPI specification at ${resolvedPath} must be a YAML/JSON object at the root.`,
    );
  }

  if (typeof parsed["swagger"] === "string") {
    throw new SpecLoadError(
      "UNSUPPORTED_VERSION",
      resolvedPath,
      `Unsupported Swagger ${parsed["swagger"]} specification at ${resolvedPath}. DocGuard only supports OpenAPI 3.0.x and 3.1.x. Convert the spec to OpenAPI 3.x first.`,
    );
  }

  const openapiVersion = parsed["openapi"];
  if (typeof openapiVersion !== "string") {
    throw new SpecLoadError(
      "INVALID_SPEC",
      resolvedPath,
      `Missing or invalid "openapi" version field in ${resolvedPath}. Expected OpenAPI 3.0.x or 3.1.x.`,
    );
  }

  if (!/^3\.[01]\.\d+(?:[-+].+)?$/.test(openapiVersion)) {
    throw new SpecLoadError(
      "UNSUPPORTED_VERSION",
      resolvedPath,
      `Unsupported OpenAPI version "${openapiVersion}" in ${resolvedPath}. DocGuard supports OpenAPI 3.0.x and 3.1.x.`,
    );
  }

  const paths = parsed["paths"];
  if (!isPlainRecord(paths)) {
    throw new SpecLoadError(
      "INVALID_SPEC",
      resolvedPath,
      `OpenAPI specification at ${resolvedPath} is missing a valid "paths" object.`,
    );
  }

  return {
    document: parsed,
    specVersion: openapiVersion,
    specDir: path.dirname(resolvedPath),
    specPath: resolvedPath,
  };
}
