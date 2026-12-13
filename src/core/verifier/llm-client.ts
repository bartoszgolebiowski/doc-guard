import type { LlmClient, VerificationPrompt } from "./types.js";

export interface OpenAiCompatibleClientConfig {
  readonly apiKey: string;
  readonly baseUrl?: string;
  readonly model?: string;
  readonly fallbackModel?: string;
  readonly timeoutMs?: number;
  readonly maxRetries?: number;
  readonly fetchImpl?: typeof fetch;
  readonly sleepImpl?: (ms: number) => Promise<void>;
}

export const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";
export const DEFAULT_OPENAI_MODEL = "gpt-4o-mini";
export const DEFAULT_LLM_TIMEOUT_MS = 60_000;
export const DEFAULT_LLM_MAX_RETRIES = 2;

const RETRYABLE_STATUS_CODES = new Set([429, 502, 503, 504]);

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function backoffWithJitter(attempt: number): number {
  const base = 800 * Math.pow(2, attempt - 1);
  const jitter = Math.floor(Math.random() * 350);
  return base + jitter;
}

interface ChatCompletionResponse {
  readonly choices?: readonly {
    readonly message?: {
      readonly content?: string | null;
    };
  }[];
  readonly error?: {
    readonly message?: string;
  };
}

export class OpenAiCompatibleLlmClient implements LlmClient {
  private readonly apiKey: string;
  private readonly endpoint: string;
  private readonly model: string;
  private readonly fallbackModel?: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleepImpl: (ms: number) => Promise<void>;

  constructor(config: OpenAiCompatibleClientConfig) {
    if (!config.apiKey || !config.apiKey.trim()) {
      throw new Error(
        "Missing DOCGUARD_API_KEY. Set DOCGUARD_API_KEY in your environment (or use --dry-run for zero AI calls).",
      );
    }
    this.apiKey = config.apiKey.trim();
    const cleanedBase = (config.baseUrl ?? DEFAULT_OPENAI_BASE_URL).trim().replace(/\/+$/, "");
    this.endpoint = cleanedBase.endsWith("/chat/completions")
      ? cleanedBase
      : `${cleanedBase}/chat/completions`;
    this.model = (config.model ?? DEFAULT_OPENAI_MODEL).trim();
    this.fallbackModel = config.fallbackModel?.trim() || undefined;
    this.timeoutMs = config.timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS;
    this.maxRetries = config.maxRetries ?? DEFAULT_LLM_MAX_RETRIES;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.sleepImpl = config.sleepImpl ?? defaultSleep;
  }

  async verify(prompt: VerificationPrompt): Promise<string> {
    let lastError: Error | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      if (attempt > 0) {
        await this.sleepImpl(backoffWithJitter(attempt));
      }

      // On the final retry attempt, switch to fallbackModel if configured
      const activeModel =
        attempt === this.maxRetries && this.fallbackModel ? this.fallbackModel : this.model;

      let response: Response;
      try {
        response = await this.fetchImpl(this.endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify({
            model: activeModel,
            temperature: 0,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: prompt.systemPrompt },
              { role: "user", content: prompt.userPrompt },
            ],
          }),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (attempt < this.maxRetries) {
          continue;
        }
        throw lastError;
      }

      if (!response.ok) {
        let detail = `HTTP ${response.status}`;
        try {
          const rawText = (await response.text()).trim();
          if (rawText) {
            try {
              const errBody = JSON.parse(rawText) as ChatCompletionResponse;
              detail = errBody.error?.message
                ? `${detail}: ${errBody.error.message}`
                : `${detail}: ${rawText.slice(0, 200)}`;
            } catch {
              detail = `${detail}: ${rawText.slice(0, 200)}`;
            }
          }
        } catch {
          // Ignore unreadable body
        }
        lastError = new Error(`LLM request failed (${detail}) for model "${activeModel}".`);
        if (RETRYABLE_STATUS_CODES.has(response.status) && attempt < this.maxRetries) {
          continue;
        }
        throw lastError;
      }

      const data = (await response.json()) as ChatCompletionResponse;
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== "string" || !content.trim()) {
        throw new Error(`LLM returned empty content for model "${activeModel}".`);
      }
      return content;
    }

    throw lastError ?? new Error(`LLM request failed for model "${this.model}".`);
  }
}
