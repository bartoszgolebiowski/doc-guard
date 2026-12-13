import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  DriftVerifier,
  OpenAiCompatibleLlmClient,
  SpecLoadError,
  buildCandidatePairs,
  buildDocIndex,
  extractContractFacts,
  type LlmClient,
} from "../core/index.js";
import {
  CLI_USAGE,
  CliArgumentError,
  parseCliArgs,
  type ParsedCliArgs,
  type ReportFormat,
} from "./args.js";
import { renderMarkdownReport, type ReportContext } from "./reporter.js";
import { renderAgentJsonReport } from "./reporters/agent-reporter.js";
import { renderHtmlReport } from "./reporters/html-reporter.js";

export const EXIT_CODE_CLEAN = 0;
export const EXIT_CODE_ERROR = 1;
export const EXIT_CODE_DRIFT_FOUND = 2;

export const CLI_VERSION = "1.0.0";

export interface RunCliDeps {
  readonly stdout?: (text: string) => void;
  readonly stderr?: (text: string) => void;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly llmClient?: LlmClient;
}

function renderSingleFormat(ctx: ReportContext, format: ReportFormat): string {
  switch (format) {
    case "html":
      return renderHtmlReport(ctx);
    case "agent-json":
      return renderAgentJsonReport(ctx);
    case "markdown":
    default:
      return renderMarkdownReport(ctx);
  }
}

async function emitReports(
  ctx: ReportContext,
  options: {
    readonly format: ReportFormat;
    readonly outputPath?: string;
    readonly reportDir?: string;
  },
  stdout: (text: string) => void,
): Promise<void> {
  if (options.reportDir) {
    const resolvedDir = path.resolve(options.reportDir);
    await mkdir(resolvedDir, { recursive: true });

    const mdPath = path.join(resolvedDir, "report.md");
    const htmlPath = path.join(resolvedDir, "report.html");
    const agentPath = path.join(resolvedDir, "report.agent.json");

    await Promise.all([
      writeFile(mdPath, renderMarkdownReport(ctx), "utf8"),
      writeFile(htmlPath, renderHtmlReport(ctx), "utf8"),
      writeFile(agentPath, renderAgentJsonReport(ctx), "utf8"),
    ]);

    stdout(
      `DocGuard reports written to ${resolvedDir}:\n  - ${mdPath}\n  - ${htmlPath}\n  - ${agentPath}\n`,
    );
    return;
  }

  const rendered = renderSingleFormat(ctx, options.format);
  if (options.outputPath) {
    const resolvedOut = path.resolve(options.outputPath);
    await mkdir(path.dirname(resolvedOut), { recursive: true });
    await writeFile(resolvedOut, rendered, "utf8");
    stdout(
      `DocGuard ${ctx.dryRun ? "dry-run" : "audit"} report (${options.format}) written to ${resolvedOut}\n`,
    );
  } else {
    stdout(`${rendered}\n`);
  }
}

export async function runCli(argv: readonly string[], deps?: RunCliDeps): Promise<number> {
  const stdout = deps?.stdout ?? ((text: string) => process.stdout.write(text));
  const stderr = deps?.stderr ?? ((text: string) => process.stderr.write(text));
  const env = deps?.env ?? process.env;

  let parsed: ParsedCliArgs;
  try {
    parsed = parseCliArgs(argv);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    stderr(`Error: ${message}\n`);
    return EXIT_CODE_ERROR;
  }

  if (parsed.command === "help") {
    stdout(`${CLI_USAGE}\n`);
    return EXIT_CODE_CLEAN;
  }

  if (parsed.command === "version") {
    stdout(`docguard v${CLI_VERSION}\n`);
    return EXIT_CODE_CLEAN;
  }

  try {
    // 1. Fail-fast OpenAPI spec extraction before any doc scanning or AI calls
    const extraction = await extractContractFacts(parsed.specPath);

    // 2. Fail-fast LLM config check before scanning large doc repos on non-dry-run
    const timeoutFromEnv = env["DOCGUARD_TIMEOUT_MS"]
      ? Number(env["DOCGUARD_TIMEOUT_MS"])
      : undefined;
    const llmClient = parsed.dryRun
      ? undefined
      : (deps?.llmClient ??
        new OpenAiCompatibleLlmClient({
          apiKey: env["DOCGUARD_API_KEY"] ?? "",
          baseUrl: env["DOCGUARD_BASE_URL"],
          model: env["DOCGUARD_MODEL"],
          fallbackModel: env["DOCGUARD_FALLBACK_MODEL"],
          ...(timeoutFromEnv && Number.isFinite(timeoutFromEnv) && timeoutFromEnv > 0
            ? { timeoutMs: timeoutFromEnv }
            : {}),
        }));

    // 3. Zero-config doc discovery & symbol indexing
    const docIndex = await buildDocIndex(parsed.docsPath, {
      exclude: parsed.exclude,
    });

    // 4. Deterministic candidate-pair matching & priority ranking
    const candidatePairs = buildCandidatePairs(extraction, docIndex);

    // 5. Dry-run path: 0 AI calls
    if (parsed.dryRun) {
      await emitReports(
        {
          specPath: parsed.specPath,
          docsPath: parsed.docsPath,
          dryRun: true,
          extraction,
          docIndex,
          candidatePairs,
          maxChecks: parsed.maxChecks,
          maxTokens: parsed.maxTokens,
        },
        {
          format: parsed.format,
          outputPath: parsed.outputPath,
          reportDir: parsed.reportDir,
        },
        stdout,
      );
      return EXIT_CODE_CLEAN;
    }

    // 6. Semantic verification path (agentic multi-stage workflow by default)
    const mode = parsed.singlePass ? "single-pass" : "agentic";
    const verifier = new DriftVerifier(llmClient!, {
      mode,
      cachePath: parsed.cachePath,
    });
    const verification = await verifier.verifyPairs(candidatePairs, {
      maxChecks: parsed.maxChecks,
      maxTokens: parsed.maxTokens,
      concurrency: parsed.concurrency,
      mode,
      cachePath: parsed.cachePath,
    });

    await emitReports(
      {
        specPath: parsed.specPath,
        docsPath: parsed.docsPath,
        dryRun: false,
        extraction,
        docIndex,
        candidatePairs,
        verification,
        maxChecks: parsed.maxChecks,
        maxTokens: parsed.maxTokens,
      },
      {
        format: parsed.format,
        outputPath: parsed.outputPath,
        reportDir: parsed.reportDir,
      },
      stdout,
    );

    return verification.confirmedFindings > 0 ? EXIT_CODE_DRIFT_FOUND : EXIT_CODE_CLEAN;
  } catch (err) {
    if (err instanceof SpecLoadError) {
      stderr(`Spec Error [${err.code}]: ${err.message}\n`);
      return EXIT_CODE_ERROR;
    }
    if (err instanceof CliArgumentError) {
      stderr(`Argument Error: ${err.message}\n`);
      return EXIT_CODE_ERROR;
    }
    const message = err instanceof Error ? err.message : String(err);
    stderr(`Fatal Error: ${message}\n`);
    return EXIT_CODE_ERROR;
  }
}
