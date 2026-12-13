import { CONTRADICTION_CATEGORIES, type FindingSeverity } from "../../core/index.js";
import type { ReportContext } from "../reporter.js";

const SARIF_LEVEL: Record<FindingSeverity, "error" | "warning" | "note"> = {
  HIGH: "error",
  MEDIUM: "warning",
  LOW: "note",
};

/**
 * Emits an OASIS SARIF 2.1.0 report compatible with GitHub Code Scanning
 * (`github/codeql-action/upload-sarif`) and enterprise compliance pipelines.
 */
export function renderSarifReport(ctx: ReportContext): string {
  const findings = ctx.verification?.findings ?? [];

  const sarif = {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "DocGuard",
            informationUri: "https://github.com/bartoszgolebiowski/doc-guard",
            version: "1.0.0",
            rules: CONTRADICTION_CATEGORIES.map((category) => ({
              id: category,
              name: category,
              shortDescription: {
                text: `OpenAPI documentation contradiction: ${category}`,
              },
            })),
          },
        },
        results: findings.map((f) => ({
          ruleId: f.category,
          level: SARIF_LEVEL[f.severity],
          message: {
            text: `${f.explanation} (OpenAPI contract: ${f.contractCitation})`,
          },
          locations: [
            {
              physicalLocation: {
                artifactLocation: {
                  uri: f.filePath,
                },
                region: {
                  startLine: f.symbolStartLine,
                  endLine: Math.max(f.symbolStartLine, f.symbolEndLine),
                },
              },
            },
          ],
          properties: {
            severity: f.severity,
            confidence: f.confidence,
            contractCitation: f.contractCitation,
            diffStatus: f.diffStatus,
            isAgentReadinessDoc: f.isLlmsTxt,
            isAgentContext: Boolean(f.isAgentContext),
          },
        })),
      },
    ],
  };

  return JSON.stringify(sarif, null, 2);
}
