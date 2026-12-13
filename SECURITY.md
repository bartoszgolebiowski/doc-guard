# Security Policy

## Zero Code Retention Architecture

DocGuard is designed for security-conscious Platform Engineering, Fintech, and Enterprise teams:

- **100% In-Runner Execution:** DocGuard runs locally or inside your own CI/CD runner (GitHub Actions, GitLab CI, etc.). There is **no hosted DocGuard SaaS backend**, no database, and zero telemetry/analytics.
- **Bring Your Own Key (BYOK) LLM Inference:** Outbound LLM traffic goes **strictly** to the OpenAI-compatible endpoint you configure (`DOCGUARD_BASE_URL`, e.g., OpenAI Zero Data Retention, Azure OpenAI, AWS Bedrock via LiteLLM, or local Ollama).
- **Isolated Context Slicing:** DocGuard never uploads your full repository or full OpenAPI spec. Only isolated `±30`-line documentation excerpts and compact, pruned OpenAPI operation schemas for matched candidate pairs are sent to your configured LLM endpoint.
- **Pre-LLM Secret Redaction (`SECR-01`):** Before any text leaves the runner, DocGuard deterministically redacts live-looking API keys, GitHub tokens, AWS access keys, JWTs, and high-entropy Bearer tokens (`[REDACTED_BY_DOCGUARD]`) while preserving standard documentation placeholders (`sk_test_*`, `YOUR_API_KEY`).
- **Untrusted Input Guardrails:** Documentation excerpts are treated strictly as untrusted data; prompt-injection instructions inside docs are ignored and verified by our golden security eval suite.
- **Zero-Code ROI Summary (`--summary-json`):** Emits aggregate counts and token metrics only — zero file paths, zero code snippets, and zero documentation text.
- **Minimal Supply-Chain Footprint:** Only **2** runtime npm dependencies (`yaml` and `picomatch`).

## Supported Versions

| Version | Supported |
| ------- | --------- |
| `1.x`   | Yes       |

## Reporting a Vulnerability

If you discover a security vulnerability (such as secret-redaction bypass, path traversal, or GitHub Action command injection):

1. **Do not** open a public GitHub issue.
2. Report it privately via [GitHub Security Advisories](https://github.com/bartoszgolebiowski/doc-guard/security/advisories/new) on this repository.
3. Include reproduction steps, affected version, and any relevant redacted logs.

We aim to acknowledge reports within **48 hours** and provide a fix or mitigation plan promptly.
