import { readFile } from "node:fs/promises";
import path from "node:path";
import { CliArgumentError } from "./args.js";

export interface DocGuardConfigTarget {
  readonly name: string;
  readonly spec: string;
  readonly baseSpec?: string;
  readonly docs?: string;
  readonly checkSpecProse?: boolean;
  readonly exclude?: readonly string[];
  readonly maxChecks?: number;
  readonly maxTokens?: number;
}

export interface DocGuardConfig {
  readonly targets: readonly DocGuardConfigTarget[];
}

function resolveOptionalPath(baseDir: string, raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw.trim()) {
    return undefined;
  }
  return path.resolve(baseDir, raw.trim());
}

/**
 * Loads and validates a declarative `docguard.config.json` multi-spec manifest.
 * Relative paths are resolved relative to the config file's directory.
 */
export async function loadDocGuardConfig(configPath: string): Promise<DocGuardConfig> {
  const resolvedConfigPath = path.resolve(configPath);
  const configDir = path.dirname(resolvedConfigPath);

  let rawText: string;
  try {
    rawText = await readFile(resolvedConfigPath, "utf8");
  } catch (err) {
    throw new CliArgumentError(
      `Failed to read config file "${configPath}": ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    throw new CliArgumentError(
      `Invalid JSON in config file "${configPath}": ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !Array.isArray((parsed as Record<string, unknown>)["targets"])
  ) {
    throw new CliArgumentError(
      `Config file "${configPath}" must contain a top-level "targets" array.`,
    );
  }

  const rawTargets = (parsed as { targets: unknown[] }).targets;
  if (rawTargets.length === 0) {
    throw new CliArgumentError(`Config file "${configPath}" has an empty "targets" array.`);
  }

  const targets: DocGuardConfigTarget[] = [];
  const seenNames = new Set<string>();
  for (let i = 0; i < rawTargets.length; i += 1) {
    const item = rawTargets[i];
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new CliArgumentError(`Config target #${i + 1} must be an object.`);
    }
    const obj = item as Record<string, unknown>;
    const name =
      typeof obj["name"] === "string" && obj["name"].trim()
        ? obj["name"].trim()
        : `target-${i + 1}`;
    const normalizedName = name.toLowerCase();
    if (seenNames.has(normalizedName)) {
      throw new CliArgumentError(`Duplicate target name "${name}" in config file "${configPath}".`);
    }
    seenNames.add(normalizedName);
    const spec = resolveOptionalPath(configDir, obj["spec"]);
    if (!spec) {
      throw new CliArgumentError(`Config target "${name}" is missing required "spec" path.`);
    }
    const baseSpec = resolveOptionalPath(configDir, obj["baseSpec"]);
    const docs = resolveOptionalPath(configDir, obj["docs"]);
    const checkSpecProse = obj["checkSpecProse"] === true;
    if (!docs && !checkSpecProse) {
      throw new CliArgumentError(
        `Config target "${name}" must specify "docs" or "checkSpecProse": true.`,
      );
    }
    const exclude = Array.isArray(obj["exclude"])
      ? obj["exclude"].filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      : undefined;
    const maxChecks =
      typeof obj["maxChecks"] === "number" &&
      Number.isInteger(obj["maxChecks"]) &&
      obj["maxChecks"] >= 0
        ? obj["maxChecks"]
        : undefined;
    const maxTokens =
      typeof obj["maxTokens"] === "number" &&
      Number.isInteger(obj["maxTokens"]) &&
      obj["maxTokens"] >= 1
        ? obj["maxTokens"]
        : undefined;

    targets.push({
      name,
      spec,
      ...(baseSpec ? { baseSpec } : {}),
      ...(docs ? { docs } : {}),
      ...(checkSpecProse ? { checkSpecProse: true } : {}),
      ...(exclude && exclude.length > 0 ? { exclude } : {}),
      ...(maxChecks !== undefined ? { maxChecks } : {}),
      ...(maxTokens !== undefined ? { maxTokens } : {}),
    });
  }

  return { targets };
}
