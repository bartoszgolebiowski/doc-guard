import type {
  ContractAuthRequirement,
  ContractFact,
  ContractParam,
  ContractRequestBody,
  ContractResponse,
  ContractSchemaNode,
  ExtractionResult,
  HttpMethod,
  ParameterLocation,
  ServerOrigin,
} from "../types.js";
import { loadOpenApiSpec } from "./loader.js";
import { resolveOpenApiRefs } from "./ref-resolver.js";

const HTTP_METHODS: readonly { key: string; method: HttpMethod }[] = [
  { key: "get", method: "GET" },
  { key: "post", method: "POST" },
  { key: "put", method: "PUT" },
  { key: "patch", method: "PATCH" },
  { key: "delete", method: "DELETE" },
  { key: "head", method: "HEAD" },
  { key: "options", method: "OPTIONS" },
];

const PLACEHOLDER_HOSTS = new Set([
  "example.com",
  "api.example.com",
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeBasePath(pathname: string): string {
  if (!pathname || pathname === "/") {
    return "";
  }
  const trimmed = pathname.replace(/\/+$/, "");
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function parseServerOrigin(serverObj: unknown): ServerOrigin | undefined {
  if (!isPlainRecord(serverObj) || typeof serverObj["url"] !== "string") {
    return undefined;
  }
  const rawUrl = serverObj["url"].trim();
  if (!rawUrl) {
    return undefined;
  }

  // Substitute OpenAPI server variable defaults
  let expandedUrl = rawUrl;
  const variables = serverObj["variables"];
  if (isPlainRecord(variables)) {
    for (const [varName, varDef] of Object.entries(variables)) {
      if (isPlainRecord(varDef) && typeof varDef["default"] === "string") {
        expandedUrl = expandedUrl.replaceAll(`{${varName}}`, varDef["default"]);
      }
    }
  }

  // Handle relative server URLs (e.g., "/v2" or "/api/v1")
  if (expandedUrl.startsWith("/")) {
    return {
      rawUrl,
      basePath: normalizeBasePath(expandedUrl),
      isPlaceholderHost: true,
    };
  }

  // Handle unexpanded template variables in URL/host safely
  const hasTemplateVar = /\{[^}]+\}/.test(expandedUrl);
  const parseable = hasTemplateVar ? expandedUrl.replace(/\{[^}]+\}/g, "placeholder") : expandedUrl;

  try {
    const parsed = new URL(parseable);
    const hostLower = parsed.host.toLowerCase();
    const hostnameLower = parsed.hostname.toLowerCase();
    const isPlaceholder =
      hasTemplateVar ||
      PLACEHOLDER_HOSTS.has(hostnameLower) ||
      hostnameLower.endsWith(".example.com");

    return {
      rawUrl,
      host: hasTemplateVar ? undefined : hostLower,
      basePath: normalizeBasePath(parsed.pathname),
      isPlaceholderHost: isPlaceholder,
    };
  } catch {
    return {
      rawUrl,
      basePath: "",
      isPlaceholderHost: true,
    };
  }
}

function extractServers(rawServers: unknown): ServerOrigin[] {
  if (!Array.isArray(rawServers)) {
    return [];
  }
  const result: ServerOrigin[] = [];
  for (const item of rawServers) {
    const origin = parseServerOrigin(item);
    if (origin) {
      result.push(origin);
    }
  }
  return result;
}

function normalizeSchema(rawSchema: unknown): ContractSchemaNode | undefined {
  if (!isPlainRecord(rawSchema)) {
    return undefined;
  }

  if (typeof rawSchema["$circularRef"] === "string") {
    return {
      types: [],
      nullable: false,
      circularRef: rawSchema["$circularRef"],
    };
  }

  let nullable = rawSchema["nullable"] === true;
  const types: string[] = [];

  const rawType = rawSchema["type"];
  if (typeof rawType === "string") {
    if (rawType === "null") {
      nullable = true;
    } else {
      types.push(rawType);
    }
  } else if (Array.isArray(rawType)) {
    for (const t of rawType) {
      if (typeof t === "string") {
        if (t === "null") {
          nullable = true;
        } else if (!types.includes(t)) {
          types.push(t);
        }
      }
    }
  }

  let properties: Record<string, ContractSchemaNode> | undefined;
  if (isPlainRecord(rawSchema["properties"])) {
    properties = {};
    for (const [propName, propVal] of Object.entries(rawSchema["properties"])) {
      const normalizedProp = normalizeSchema(propVal);
      if (normalizedProp) {
        properties[propName] = normalizedProp;
      }
    }
    if (types.length === 0) {
      types.push("object");
    }
  }

  const items = normalizeSchema(rawSchema["items"]);
  if (items && types.length === 0) {
    types.push("array");
  }

  let required: string[] | undefined;
  if (Array.isArray(rawSchema["required"])) {
    const reqList = rawSchema["required"].filter((r): r is string => typeof r === "string");
    if (reqList.length > 0) {
      required = Array.from(new Set(reqList)).sort();
    }
  }

  let enumValues: unknown[] | undefined;
  if (Array.isArray(rawSchema["enum"])) {
    enumValues = rawSchema["enum"];
  } else if ("const" in rawSchema) {
    enumValues = [rawSchema["const"]];
  }

  let oneOf: ContractSchemaNode[] | undefined;
  if (Array.isArray(rawSchema["oneOf"])) {
    const variants = rawSchema["oneOf"]
      .map((v) => normalizeSchema(v))
      .filter((v): v is ContractSchemaNode => v !== undefined);
    if (variants.length > 0) {
      oneOf = variants;
    }
  }

  let anyOf: ContractSchemaNode[] | undefined;
  if (Array.isArray(rawSchema["anyOf"])) {
    const variants = rawSchema["anyOf"]
      .map((v) => normalizeSchema(v))
      .filter((v): v is ContractSchemaNode => v !== undefined);
    if (variants.length > 0) {
      anyOf = variants;
    }
  }

  const node: ContractSchemaNode = {
    types,
    nullable,
    ...(required ? { required } : {}),
    ...(properties ? { properties } : {}),
    ...(items ? { items } : {}),
    ...(enumValues ? { enum: enumValues } : {}),
    ...("default" in rawSchema ? { default: rawSchema["default"] } : {}),
    ...(typeof rawSchema["format"] === "string" ? { format: rawSchema["format"] } : {}),
    ...(typeof rawSchema["minimum"] === "number" ? { minimum: rawSchema["minimum"] } : {}),
    ...(typeof rawSchema["maximum"] === "number" ? { maximum: rawSchema["maximum"] } : {}),
    ...(typeof rawSchema["minLength"] === "number" ? { minLength: rawSchema["minLength"] } : {}),
    ...(typeof rawSchema["maxLength"] === "number" ? { maxLength: rawSchema["maxLength"] } : {}),
    ...(typeof rawSchema["pattern"] === "string" ? { pattern: rawSchema["pattern"] } : {}),
    ...(rawSchema["deprecated"] === true ? { deprecated: true } : {}),
    ...(oneOf ? { oneOf } : {}),
    ...(anyOf ? { anyOf } : {}),
  };

  return node;
}

function isParameterLocation(val: unknown): val is ParameterLocation {
  return val === "path" || val === "query" || val === "header" || val === "cookie";
}

function extractMergedParameters(
  pathLevelParams: unknown,
  opLevelParams: unknown,
): ContractParam[] {
  const byKey = new Map<string, ContractParam>();

  const ingest = (list: unknown): void => {
    if (!Array.isArray(list)) {
      return;
    }
    for (const raw of list) {
      if (!isPlainRecord(raw)) {
        continue;
      }
      const name = raw["name"];
      const loc = raw["in"];
      if (typeof name !== "string" || !isParameterLocation(loc)) {
        continue;
      }
      const schema = normalizeSchema(raw["schema"]);
      const required = loc === "path" ? true : raw["required"] === true;
      const deprecated = raw["deprecated"] === true;

      byKey.set(`${loc}::${name}`, {
        name,
        in: loc,
        required,
        deprecated,
        ...(schema ? { schema } : {}),
      });
    }
  };

  ingest(pathLevelParams);
  ingest(opLevelParams);

  return Array.from(byKey.values()).sort((a, b) => {
    const ka = `${a.in}:${a.name}`;
    const kb = `${b.in}:${b.name}`;
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
}

function resolveEffectiveAuth(
  rootSecurity: unknown,
  opSecurity: unknown,
  securitySchemes: Record<string, unknown>,
): ContractAuthRequirement[][] {
  // Operation-level security overrides root security; security: [] means explicitly public (no auth)
  const effective = opSecurity !== undefined ? opSecurity : rootSecurity;
  if (!Array.isArray(effective) || effective.length === 0) {
    return [];
  }

  const requirements: ContractAuthRequirement[][] = [];
  for (const secObj of effective) {
    if (!isPlainRecord(secObj)) {
      continue;
    }
    const entries = Object.entries(secObj);
    if (entries.length === 0) {
      // Empty object `{}` in security array denotes optional auth
      requirements.push([]);
      continue;
    }
    const andGroup: ContractAuthRequirement[] = [];
    for (const [schemeName, scopesRaw] of entries) {
      const schemeDef = securitySchemes[schemeName];
      const scopes = Array.isArray(scopesRaw)
        ? scopesRaw.filter((s): s is string => typeof s === "string")
        : [];

      if (isPlainRecord(schemeDef) && typeof schemeDef["type"] === "string") {
        const type = schemeDef["type"];
        if (type === "http") {
          const httpScheme =
            typeof schemeDef["scheme"] === "string" ? schemeDef["scheme"] : "bearer";
          andGroup.push({
            schemeName,
            type,
            location: "header",
            headerOrParamName: "Authorization",
            httpScheme,
            ...(scopes.length > 0 ? { scopes } : {}),
          });
        } else if (type === "apiKey") {
          const loc = schemeDef["in"];
          const location = loc === "header" || loc === "query" || loc === "cookie" ? loc : "header";
          const headerOrParamName =
            typeof schemeDef["name"] === "string" ? schemeDef["name"] : schemeName;
          andGroup.push({
            schemeName,
            type,
            location,
            headerOrParamName,
            ...(scopes.length > 0 ? { scopes } : {}),
          });
        } else {
          andGroup.push({
            schemeName,
            type,
            ...(scopes.length > 0 ? { scopes } : {}),
          });
        }
      } else {
        andGroup.push({
          schemeName,
          type: "unknown",
          ...(scopes.length > 0 ? { scopes } : {}),
        });
      }
    }
    requirements.push(andGroup);
  }

  return requirements;
}

function extractRequestBodies(rawRequestBody: unknown): ContractRequestBody[] {
  if (!isPlainRecord(rawRequestBody) || !isPlainRecord(rawRequestBody["content"])) {
    return [];
  }
  const required = rawRequestBody["required"] === true;
  const bodies: ContractRequestBody[] = [];

  for (const [contentType, mediaObj] of Object.entries(rawRequestBody["content"])) {
    if (!isPlainRecord(mediaObj)) {
      continue;
    }
    const schema = normalizeSchema(mediaObj["schema"]);
    bodies.push({
      contentType,
      required,
      ...(schema ? { schema } : {}),
    });
  }

  return bodies.sort((a, b) =>
    a.contentType < b.contentType ? -1 : a.contentType > b.contentType ? 1 : 0,
  );
}

function extractResponses(rawResponses: unknown): ContractResponse[] {
  if (!isPlainRecord(rawResponses)) {
    return [];
  }
  const responses: ContractResponse[] = [];

  for (const [statusCode, respObj] of Object.entries(rawResponses)) {
    if (!isPlainRecord(respObj)) {
      continue;
    }
    const contentTypes: string[] = [];
    const schemaByContentType: Record<string, ContractSchemaNode> = {};

    if (isPlainRecord(respObj["content"])) {
      for (const [contentType, mediaObj] of Object.entries(respObj["content"])) {
        contentTypes.push(contentType);
        if (isPlainRecord(mediaObj)) {
          const schema = normalizeSchema(mediaObj["schema"]);
          if (schema) {
            schemaByContentType[contentType] = schema;
          }
        }
      }
    }

    contentTypes.sort();
    responses.push({
      statusCode,
      contentTypes,
      ...(Object.keys(schemaByContentType).length > 0 ? { schemaByContentType } : {}),
    });
  }

  return responses.sort((a, b) =>
    a.statusCode < b.statusCode ? -1 : a.statusCode > b.statusCode ? 1 : 0,
  );
}

export async function extractContractFacts(specPath: string): Promise<ExtractionResult> {
  const loaded = await loadOpenApiSpec(specPath);
  const { document, warnings } = resolveOpenApiRefs(loaded.document, loaded.specDir);

  const rootServers = extractServers(document["servers"]);
  const rootSecurity = document["security"];
  const components = isPlainRecord(document["components"]) ? document["components"] : {};
  const securitySchemes = isPlainRecord(components["securitySchemes"])
    ? components["securitySchemes"]
    : {};

  const collectPathItems = (container: Record<string, unknown>, isWebhook: boolean): void => {
    for (const [rawKey, pathItem] of Object.entries(container)) {
      if (!isPlainRecord(pathItem)) {
        continue;
      }
      const pathTemplate = isWebhook ? rawKey : rawKey.startsWith("/") ? rawKey : `/${rawKey}`;
      const pathServers = extractServers(pathItem["servers"]);
      const pathParams = pathItem["parameters"];

      for (const { key, method } of HTTP_METHODS) {
        const op = pathItem[key];
        if (!isPlainRecord(op)) {
          continue;
        }

        const opServers = extractServers(op["servers"]);
        const effectiveServers =
          opServers.length > 0 ? opServers : pathServers.length > 0 ? pathServers : rootServers;

        const parameters = extractMergedParameters(pathParams, op["parameters"]);
        const auth = resolveEffectiveAuth(rootSecurity, op["security"], securitySchemes);
        const requestBodies = extractRequestBodies(op["requestBody"]);
        const responses = extractResponses(op["responses"]);
        const deprecated = op["deprecated"] === true;
        const operationId = typeof op["operationId"] === "string" ? op["operationId"] : undefined;

        facts.push({
          operationKey: isWebhook
            ? `WEBHOOK ${method} ${pathTemplate}`
            : `${method} ${pathTemplate}`,
          method,
          pathTemplate,
          ...(isWebhook ? { isWebhook: true } : {}),
          ...(operationId ? { operationId } : {}),
          servers: effectiveServers,
          deprecated,
          auth,
          parameters,
          requestBodies,
          responses,
        });
      }
    }
  };

  const paths = isPlainRecord(document["paths"]) ? document["paths"] : {};
  const webhooks = isPlainRecord(document["webhooks"])
    ? document["webhooks"]
    : isPlainRecord(document["x-webhooks"])
      ? (document["x-webhooks"] as Record<string, unknown>)
      : {};

  const facts: ContractFact[] = [];
  collectPathItems(paths, false);
  collectPathItems(webhooks, true);

  facts.sort((a, b) =>
    a.operationKey < b.operationKey ? -1 : a.operationKey > b.operationKey ? 1 : 0,
  );

  return {
    specVersion: loaded.specVersion,
    servers: rootServers,
    facts,
    warnings,
  };
}
