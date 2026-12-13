import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  DriftVerifier,
  OpenAiCompatibleLlmClient,
  SpecLoadError,
  buildCandidatePairs,
  buildDocIndex,
  buildSpecProseCandidatePairs,
  diffContractFacts,
  extractContractFacts,
  filterCandidatePairsByDiff,
  type CandidatePair,
  type ContractDiffResult,
  type DocIndex,
  type LlmClient,
} from "../core/index.js";
import {
  CLI_USAGE,
  CliArgumentError,
  parseCliArgs,
  type ParsedCliArgs,
  type ReportFormat,
  type ScanCliArgs,
} from "./args.js";
import { loadDocGuardConfig } from "./config.js";
import { renderMarkdownReport, type ReportContext } from "./reporter.js";
import { renderAgentJsonReport } from "./reporters/agent-reporter.js";
import { renderHtmlReport } from "./reporters/html-reporter.js";
import { renderPrCommentReport } from "./reporters/pr-comment-reporter.js";
import { renderRoiSummaryJson } from "./reporters/roi-summary.js";
import { renderSarifReport } from "./reporters/sarif-reporter.js";

export const EXIT_CODE_CLEAN = 0;
export const EXIT_CODE_ERROR = 1;
export const EXIT_CODE_DRIFT_FOUND = 2;
export const DEFAULT_MAX_CHANGED_OPS = 25;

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
    case "pr-comment":
      return renderPrCommentReport(ctx);
    case "sarif":
      return renderSarifReport(ctx);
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
    readonly summaryJsonPath?: string;
  },
  stdout: (text: string) => void,
): Promise<void> {
  if (options.summaryJsonPath) {
    const resolvedSummary = path.resolve(options.summaryJsonPath);
    await mkdir(path.dirname(resolvedSummary), { recursive: true });
    await writeFile(resolvedSummary, renderRoiSummaryJson(ctx), "utf8");
  }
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

function scopeFilePathForTarget(filePath: string, safeName: string): string {
  const ext = path.extname(filePath);
  if (!ext) {
    return `${filePath}.${safeName}`;
  }
  return `${filePath.slice(0, -ext.length)}.${safeName}${ext}`;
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
    if (parsed.configPath) {
      const config = await loadDocGuardConfig(parsed.configPath);
      let worstExitCode = EXIT_CODE_CLEAN;

      for (const target of config.targets) {
        const safeName = target.name.replace(/[^a-zA-Z0-9._-]+/g, "-");
        const targetScan: ScanCliArgs & { readonly specPath: string } = {
          ...parsed,
          specPath: target.spec,
          ...(target.baseSpec ? { baseSpecPath: target.baseSpec } : {}),
          ...(target.docs ? { docsPath: target.docs } : {}),
          checkSpecProse: target.checkSpecProse ?? parsed.checkSpecProse,
          exclude: [...parsed.exclude, ...(target.exclude ?? [])],
          ...(target.maxChecks !== undefined ? { maxChecks: target.maxChecks } : {}),
          ...(target.maxTokens !== undefined ? { maxTokens: target.maxTokens } : {}),
          ...(parsed.reportDir ? { reportDir: path.join(parsed.reportDir, safeName) } : {}),
          ...(parsed.outputPath
            ? { outputPath: scopeFilePathForTarget(parsed.outputPath, safeName) }
            : {}),
          ...(parsed.summaryJsonPath
            ? { summaryJsonPath: scopeFilePathForTarget(parsed.summaryJsonPath, safeName) }
            : {}),
        };
        const code = await runSingleScan(targetScan, stdout, env, deps);
        if (code === EXIT_CODE_ERROR) {
          return EXIT_CODE_ERROR;
        }
        if (code === EXIT_CODE_DRIFT_FOUND) {
          worstExitCode = EXIT_CODE_DRIFT_FOUND;
        }
      }
      return worstExitCode;
    }

    return await runSingleScan(
      parsed as ScanCliArgs & { readonly specPath: string },
      stdout,
      env,
      deps,
    );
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

async function runSingleScan(
  parsed: ScanCliArgs & { readonly specPath: string },
  stdout: (text: string) => void,
  env: Readonly<Record<string, string | undefined>>,
  deps?: RunCliDeps,
): Promise<number> {
  const reportOptions = {
    format: parsed.format,
    outputPath: parsed.outputPath,
    reportDir: parsed.reportDir,
    summaryJsonPath: parsed.summaryJsonPath,
  };

  // 1. Fail-fast OpenAPI spec extraction before any doc scanning or AI calls
  const extraction = await extractContractFacts(parsed.specPath);

  const docsLabel = parsed.docsPath ?? "(spec-prose-only)";
  const emptyDocIndex: DocIndex = {
    docsRoot: parsed.docsPath
      ? path.resolve(parsed.docsPath)
      : path.dirname(path.resolve(parsed.specPath)),
    filesScanned: 0,
    filesSkippedOversized: 0,
    files: [],
    totalSymbols: 0,
    totalSuppressedSymbols: 0,
  };

  // 1b. Optional incremental diff mode (--base-spec): deterministic No-Op & Giant-PR guardrails
  let contractDiff: ContractDiffResult | undefined;
  const maxChangedOps = parsed.maxChangedOps ?? DEFAULT_MAX_CHANGED_OPS;
  if (parsed.baseSpecPath) {
    const baseExtraction = await extractContractFacts(parsed.baseSpecPath);
    contractDiff = diffContractFacts(baseExtraction, extraction);

    if (!contractDiff.hasContractChanges) {
      await emitReports(
        {
          specPath: parsed.specPath,
          docsPath: docsLabel,
          dryRun: parsed.dryRun,
          extraction,
          docIndex: emptyDocIndex,
          candidatePairs: [],
          contractDiff,
          maxChecks: parsed.maxChecks,
          maxTokens: parsed.maxTokens,
          maxChangedOps,
        },
        reportOptions,
        stdout,
      );
      return EXIT_CODE_CLEAN;
    }

    if (!parsed.dryRun && contractDiff.changedOperationKeys.length > maxChangedOps) {
      await emitReports(
        {
          specPath: parsed.specPath,
          docsPath: docsLabel,
          dryRun: false,
          extraction,
          docIndex: emptyDocIndex,
          candidatePairs: [],
          contractDiff,
          giantPrSkipped: true,
          maxChecks: parsed.maxChecks,
          maxTokens: parsed.maxTokens,
          maxChangedOps,
        },
        reportOptions,
        stdout,
      );
      return EXIT_CODE_CLEAN;
    }
  }

  // 2. Zero-config doc discovery & symbol indexing (optional when --check-spec-prose is set)
  const docIndex = parsed.docsPath
    ? await buildDocIndex(parsed.docsPath, { exclude: parsed.exclude })
    : emptyDocIndex;

  // 3. Deterministic candidate-pair matching (+ optional spec-prose self-contradiction pairs)
  const docPairs = parsed.docsPath ? buildCandidatePairs(extraction, docIndex) : [];
  const specProsePairs = parsed.checkSpecProse
    ? await buildSpecProseCandidatePairs(parsed.specPath, extraction)
    : [];
  const allCandidatePairs: CandidatePair[] = [...docPairs, ...specProsePairs];
  const candidatePairs = contractDiff
    ? filterCandidatePairsByDiff(allCandidatePairs, contractDiff)
    : allCandidatePairs;

  // 4. Dry-run path: 0 AI calls
  if (parsed.dryRun) {
    await emitReports(
      {
        specPath: parsed.specPath,
        docsPath: docsLabel,
        dryRun: true,
        extraction,
        docIndex,
        candidatePairs,
        contractDiff,
        maxChecks: parsed.maxChecks,
        maxTokens: parsed.maxTokens,
        maxChangedOps,
      },
      reportOptions,
      stdout,
    );
    return EXIT_CODE_CLEAN;
  }

  // 5. Fail-fast LLM config check (only after No-Op / Giant-PR / dry-run short-circuits)
  const timeoutFromEnv = env["DOCGUARD_TIMEOUT_MS"]
    ? Number(env["DOCGUARD_TIMEOUT_MS"])
    : undefined;
  const maxRetriesFromEnv = env["DOCGUARD_MAX_RETRIES"]
    ? Number(env["DOCGUARD_MAX_RETRIES"])
    : undefined;
  const llmClient =
    deps?.llmClient ??
    new OpenAiCompatibleLlmClient({
      apiKey: env["DOCGUARD_API_KEY"] ?? "",
      baseUrl: env["DOCGUARD_BASE_URL"],
      model: env["DOCGUARD_MODEL"],
      fallbackModel: env["DOCGUARD_FALLBACK_MODEL"],
      ...(timeoutFromEnv && Number.isFinite(timeoutFromEnv) && timeoutFromEnv > 0
        ? { timeoutMs: timeoutFromEnv }
        : {}),
      ...(maxRetriesFromEnv !== undefined &&
      Number.isInteger(maxRetriesFromEnv) &&
      maxRetriesFromEnv >= 0 &&
      maxRetriesFromEnv <= 10
        ? { maxRetries: maxRetriesFromEnv }
        : {}),
    });

  // 6. Semantic verification path (agentic multi-stage or --deep tool-calling agent)
  const mode = parsed.singlePass ? "single-pass" : parsed.deep ? "deep" : "agentic";
  const verifier = new DriftVerifier(llmClient, {
    mode,
    deepMaxSteps: parsed.maxSteps,
    deepContext: { extraction, docIndex },
    cachePath: parsed.cachePath,
  });
  const verification = await verifier.verifyPairs(candidatePairs, {
    maxChecks: parsed.maxChecks,
    maxTokens: parsed.maxTokens,
    concurrency: parsed.concurrency,
    mode,
    deepMaxSteps: parsed.maxSteps,
    deepContext: { extraction, docIndex },
    cachePath: parsed.cachePath,
  });

  await emitReports(
    {
      specPath: parsed.specPath,
      docsPath: docsLabel,
      dryRun: false,
      extraction,
      docIndex,
      candidatePairs,
      verification,
      contractDiff,
      maxChecks: parsed.maxChecks,
      maxTokens: parsed.maxTokens,
      maxChangedOps,
    },
    reportOptions,
    stdout,
  );

  return verification.confirmedFindings > 0 ? EXIT_CODE_DRIFT_FOUND : EXIT_CODE_CLEAN;
}
