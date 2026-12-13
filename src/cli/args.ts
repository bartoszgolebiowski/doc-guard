export type ReportFormat = "markdown" | "html" | "agent-json" | "pr-comment" | "sarif";

export interface ScanCliArgs {
  readonly command: "scan";
  readonly configPath?: string;
  readonly specPath?: string;
  readonly baseSpecPath?: string;
  readonly docsPath?: string;
  readonly checkSpecProse: boolean;
  readonly exclude: readonly string[];
  readonly dryRun: boolean;
  readonly singlePass: boolean;
  readonly deep: boolean;
  readonly maxSteps?: number;
  readonly maxChecks?: number;
  readonly maxTokens?: number;
  readonly maxChangedOps?: number;
  readonly concurrency?: number;
  readonly format: ReportFormat;
  readonly outputPath?: string;
  readonly reportDir?: string;
  readonly summaryJsonPath?: string;
  readonly cachePath?: string;
}

export interface HelpCliArgs {
  readonly command: "help";
}

export interface VersionCliArgs {
  readonly command: "version";
}

export type ParsedCliArgs = ScanCliArgs | HelpCliArgs | VersionCliArgs;

export class CliArgumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliArgumentError";
  }
}

export const CLI_USAGE = `DocGuard — OpenAPI Documentation Truth Linter

Usage:
  docguard scan --spec <path> --docs <path> [options]

Options:
  --config <file>            Multi-spec config JSON (docguard.config.json) defining multiple targets
  --spec <path>              Path to OpenAPI 3.0 / 3.1 YAML or JSON specification (required unless --config)
  --base-spec <path>         Optional base OpenAPI spec for incremental diff mode (0 changes = 0 AI calls)
  --docs <path>              Path to target documentation directory (required unless --check-spec-prose or --config)
  --check-spec-prose         Also verify OpenAPI internal descriptions/examples against their own schema
  --exclude <glob>           Glob pattern to exclude from doc scanning (repeatable)
  --dry-run                  Run deterministic extraction & discovery with 0 AI calls
  --single-pass              Disable multi-stage Detective -> Critic -> Repair workflow
  --deep                     Enable tool-calling Deep Investigation Agent (Goal/AC/DoD loop) on flagged pairs
  --max-steps <N>            Max tool-calling steps per pair in --deep mode (default: 5)
  --max-checks <N>           Maximum number of candidate pairs to verify via LLM
  --max-tokens <N>           Hard LLM token budget circuit breaker (stops new checks once reached)
  --max-changed-ops <N>      Giant-PR guardrail in diff mode (default: 25 changed operations)
  --concurrency <N>          Max concurrent LLM verifications (default: 5)
  --format <fmt>             Output format: markdown | html | agent-json | pr-comment | sarif (default: markdown)
  --output <file>            Write single report (in --format) to <file> instead of stdout
  --report-dir <dir>         Generate ALL 3 reports in <dir>: report.md, report.html, report.agent.json
  --summary-json <file>      Write zero-code ROI summary metadata JSON to <file>
  --cache <file>             Checkpoint/resume cache JSON (skips already-verified pairs on retry)
  -h, --help                 Show this help message
  -v, --version              Show version

Environment (for live semantic verification):
  DOCGUARD_API_KEY           API key for your OpenAI-compatible LLM provider
  DOCGUARD_BASE_URL          Optional base URL (default: https://api.openai.com/v1)
  DOCGUARD_MODEL             Optional model name (default: gpt-4o-mini)
  DOCGUARD_FALLBACK_MODEL    Optional fallback model used on final retry
  DOCGUARD_TIMEOUT_MS        Optional per-request timeout in ms (default: 60000)
  DOCGUARD_MAX_RETRIES       Optional max retries on 429/5xx/network errors (default: 3)

Exit Codes:
  0  Clean (no confirmed drift, or --dry-run succeeded)
  2  Documentation drift found (confirmed findings >= 0.85 confidence)
  1  Fatal input, spec, or runtime error
`;

const VALID_FORMATS = new Set<ReportFormat>([
  "markdown",
  "html",
  "agent-json",
  "pr-comment",
  "sarif",
]);

function parsePositiveOrZeroInt(flag: string, raw: string, min = 0): number {
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < min) {
    throw new CliArgumentError(
      `Invalid value for ${flag}: "${raw}". Expected an integer >= ${min}.`,
    );
  }
  return parsed;
}

export function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
  if (argv.length === 0 || argv.includes("-h") || argv.includes("--help")) {
    return { command: "help" };
  }
  if (argv.includes("-v") || argv.includes("--version")) {
    return { command: "version" };
  }

  const subcommand = argv[0];
  if (subcommand !== "scan") {
    throw new CliArgumentError(
      `Unknown command "${subcommand}". Expected "docguard scan --spec <path> --docs <path>".`,
    );
  }

  let configPath: string | undefined;
  let specPath: string | undefined;
  let baseSpecPath: string | undefined;
  let docsPath: string | undefined;
  let checkSpecProse = false;
  const exclude: string[] = [];
  let dryRun = false;
  let singlePass = false;
  let deep = false;
  let maxSteps: number | undefined;
  let maxChecks: number | undefined;
  let maxTokens: number | undefined;
  let maxChangedOps: number | undefined;
  let concurrency: number | undefined;
  let format: ReportFormat = "markdown";
  let outputPath: string | undefined;
  let reportDir: string | undefined;
  let summaryJsonPath: string | undefined;
  let cachePath: string | undefined;

  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i]!;

    const readValue = (flag: string, allowDashPrefix = false): string => {
      const next = argv[i + 1];
      if (!next || (!allowDashPrefix && next.startsWith("-"))) {
        throw new CliArgumentError(`Missing value for ${flag}.`);
      }
      i += 1;
      return next;
    };

    if (arg === "--config") {
      configPath = readValue("--config");
    } else if (arg.startsWith("--config=")) {
      configPath = arg.slice("--config=".length);
    } else if (arg === "--spec") {
      specPath = readValue("--spec");
    } else if (arg.startsWith("--spec=")) {
      specPath = arg.slice("--spec=".length);
    } else if (arg === "--base-spec") {
      baseSpecPath = readValue("--base-spec");
    } else if (arg.startsWith("--base-spec=")) {
      baseSpecPath = arg.slice("--base-spec=".length);
    } else if (arg === "--docs") {
      docsPath = readValue("--docs");
    } else if (arg.startsWith("--docs=")) {
      docsPath = arg.slice("--docs=".length);
    } else if (arg === "--exclude") {
      exclude.push(readValue("--exclude"));
    } else if (arg.startsWith("--exclude=")) {
      const val = arg.slice("--exclude=".length).trim();
      if (!val) {
        throw new CliArgumentError("Missing value for --exclude.");
      }
      exclude.push(val);
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--check-spec-prose") {
      checkSpecProse = true;
    } else if (arg === "--single-pass") {
      singlePass = true;
    } else if (arg === "--deep") {
      deep = true;
    } else if (arg === "--max-steps") {
      maxSteps = parsePositiveOrZeroInt("--max-steps", readValue("--max-steps", true), 1);
    } else if (arg.startsWith("--max-steps=")) {
      maxSteps = parsePositiveOrZeroInt("--max-steps", arg.slice("--max-steps=".length), 1);
    } else if (arg === "--max-checks") {
      maxChecks = parsePositiveOrZeroInt("--max-checks", readValue("--max-checks", true), 0);
    } else if (arg.startsWith("--max-checks=")) {
      maxChecks = parsePositiveOrZeroInt("--max-checks", arg.slice("--max-checks=".length), 0);
    } else if (arg === "--max-tokens") {
      maxTokens = parsePositiveOrZeroInt("--max-tokens", readValue("--max-tokens", true), 1);
    } else if (arg.startsWith("--max-tokens=")) {
      maxTokens = parsePositiveOrZeroInt("--max-tokens", arg.slice("--max-tokens=".length), 1);
    } else if (arg === "--max-changed-ops") {
      maxChangedOps = parsePositiveOrZeroInt(
        "--max-changed-ops",
        readValue("--max-changed-ops", true),
        1,
      );
    } else if (arg.startsWith("--max-changed-ops=")) {
      maxChangedOps = parsePositiveOrZeroInt(
        "--max-changed-ops",
        arg.slice("--max-changed-ops=".length),
        1,
      );
    } else if (arg === "--concurrency") {
      concurrency = parsePositiveOrZeroInt("--concurrency", readValue("--concurrency", true), 1);
    } else if (arg.startsWith("--concurrency=")) {
      concurrency = parsePositiveOrZeroInt("--concurrency", arg.slice("--concurrency=".length), 1);
    } else if (arg === "--format") {
      const val = readValue("--format").trim().toLowerCase() as ReportFormat;
      if (!VALID_FORMATS.has(val)) {
        throw new CliArgumentError(
          `Invalid --format "${val}". Expected markdown, html, or agent-json.`,
        );
      }
      format = val;
    } else if (arg.startsWith("--format=")) {
      const val = arg.slice("--format=".length).trim().toLowerCase() as ReportFormat;
      if (!VALID_FORMATS.has(val)) {
        throw new CliArgumentError(
          `Invalid --format "${val}". Expected markdown, html, or agent-json.`,
        );
      }
      format = val;
    } else if (arg === "--output") {
      outputPath = readValue("--output");
    } else if (arg.startsWith("--output=")) {
      outputPath = arg.slice("--output=".length);
    } else if (arg === "--report-dir") {
      reportDir = readValue("--report-dir");
    } else if (arg.startsWith("--report-dir=")) {
      reportDir = arg.slice("--report-dir=".length);
    } else if (arg === "--summary-json") {
      summaryJsonPath = readValue("--summary-json");
    } else if (arg.startsWith("--summary-json=")) {
      summaryJsonPath = arg.slice("--summary-json=".length);
    } else if (arg === "--cache") {
      cachePath = readValue("--cache");
    } else if (arg.startsWith("--cache=")) {
      cachePath = arg.slice("--cache=".length);
    } else {
      throw new CliArgumentError(`Unknown option "${arg}". Run "docguard --help" for usage.`);
    }
  }

  if (!configPath) {
    if (!specPath) {
      throw new CliArgumentError("Missing required flag: --spec <path> (or --config <file>).");
    }
    if (!docsPath && !checkSpecProse) {
      throw new CliArgumentError(
        "Missing required flag: --docs <path> (or pass --check-spec-prose).",
      );
    }
  }

  return {
    command: "scan",
    ...(configPath !== undefined ? { configPath } : {}),
    ...(specPath !== undefined ? { specPath } : {}),
    ...(baseSpecPath !== undefined ? { baseSpecPath } : {}),
    ...(docsPath !== undefined ? { docsPath } : {}),
    checkSpecProse,
    exclude,
    dryRun,
    singlePass,
    deep,
    format,
    ...(maxSteps !== undefined ? { maxSteps } : {}),
    ...(maxChecks !== undefined ? { maxChecks } : {}),
    ...(maxTokens !== undefined ? { maxTokens } : {}),
    ...(maxChangedOps !== undefined ? { maxChangedOps } : {}),
    ...(concurrency !== undefined ? { concurrency } : {}),
    ...(outputPath !== undefined ? { outputPath } : {}),
    ...(reportDir !== undefined ? { reportDir } : {}),
    ...(summaryJsonPath !== undefined ? { summaryJsonPath } : {}),
    ...(cachePath !== undefined ? { cachePath } : {}),
  };
}
