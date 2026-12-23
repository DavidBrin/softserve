import { sseParser } from "../lib/client/sse";
import type { RoleConfig } from "./models";
import type { Prompt } from "./prompts";

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

/** What one model did. `life` means it is thinking; the thoughts themselves are dropped here. */
export type ModelEvent =
  | { type: "life" }
  | { type: "text"; delta: string }
  | { type: "end"; finish: string; inputTokens: number; outputTokens: number };

export type FailureReason = "busy" | "quota" | "blocked" | "config" | "location";
export class ModelError extends Error {
  constructor(readonly reason: FailureReason, message: string) { super(message); this.name = "ModelError"; }
}

export function requestBody(prompt: Prompt, config: RoleConfig) {
  return {
    systemInstruction: { parts: [{ text: prompt.system }] },
    contents: [{ role: "user", parts: [{ text: prompt.user }] }],
    generationConfig: {
      maxOutputTokens: config.maxOutputTokens,
      thinkingConfig: { thinkingLevel: config.thinking, includeThoughts: true },
      ...(config.schema ? { responseMimeType: "application/json", responseJsonSchema: config.schema } : {}),
    },
  };
}

interface ApiError { code?: number | string; status?: string; message?: string; details?: { violations?: { quotaId?: string }[] }[] }
interface Chunk {
  error?: ApiError;
  promptFeedback?: { blockReason?: string };
  candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}

const BLOCKED = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST"]);

export function classifyError(status: number, error: ApiError): ModelError {
  const message = error.message ?? `HTTP ${status}`;
  if (status === 429 || error.status === "RESOURCE_EXHAUSTED") {
    const daily = error.code === "quota_exceeded"
      || (error.details ?? []).some((d) => (d.violations ?? []).some((v) => v.quotaId?.includes("PerDay")));
    return new ModelError(daily ? "quota" : "busy", message);
  }
  if (status >= 500 || status === 408) return new ModelError("busy", message);
  if (/location is not supported/i.test(message)) return new ModelError("location", message);
  return new ModelError("config", message);
}

function parseError(status: number, body: string): ModelError {
  let error: ApiError = {};
  try {
    const parsed = JSON.parse(body);
    error = (Array.isArray(parsed) ? parsed[0] : parsed)?.error ?? {};
  } catch { /* not JSON: the status alone decides */ }
  return classifyError(status, error);
}

/** Streams one model. Throws ModelError when the API refuses; other errors mean the connection broke. */
export async function* streamModel(
  model: string, prompt: Prompt, config: RoleConfig,
  deps: { apiKey: string; fetch: typeof fetch; signal: AbortSignal },
): AsyncGenerator<ModelEvent> {
  const response = await deps.fetch(`${BASE}/${model}:streamGenerateContent?alt=sse`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": deps.apiKey },
    body: JSON.stringify(requestBody(prompt, config)),
    signal: deps.signal,
  });
  if (!response.ok) throw parseError(response.status, await response.text().catch(() => ""));
  if (!response.body) throw new Error("The response had no body.");

  const parse = sseParser();
  const decoder = new TextDecoder();
  const reader = response.body.getReader();
  let finish = "", inputTokens = 0, outputTokens = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      // A final blank line lets the parser release an event the server did not terminate.
      const events = parse(done ? `${decoder.decode()}\n\n` : decoder.decode(value, { stream: true }));
      for (const { data } of events) {
        if (data === "[DONE]") continue;
        const chunk = JSON.parse(data) as Chunk;
        if (chunk.error) throw classifyError(Number(chunk.error.code) || 500, chunk.error);
        if (chunk.promptFeedback?.blockReason) throw new ModelError("blocked", chunk.promptFeedback.blockReason);
        if (chunk.usageMetadata) {
          inputTokens = chunk.usageMetadata.promptTokenCount ?? inputTokens;
          outputTokens = (chunk.usageMetadata.candidatesTokenCount ?? 0) + (chunk.usageMetadata.thoughtsTokenCount ?? 0);
        }
        const candidate = chunk.candidates?.[0];
        for (const part of candidate?.content?.parts ?? []) {
          if (!part.text) continue;
          yield part.thought ? { type: "life" } : { type: "text", delta: part.text };
        }
        if (candidate?.finishReason) finish = candidate.finishReason;
        if (BLOCKED.has(finish)) throw new ModelError("blocked", finish);
      }
      if (done) break;
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
  if (!finish) throw new Error("The stream ended early.");
  yield { type: "end", finish, inputTokens, outputTokens };
}
