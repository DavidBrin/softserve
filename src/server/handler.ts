import type { StepEvent } from "../lib/client/wire";
import type { StepErrorKind } from "../lib/types";
import { realClock, runLadder, type Clock } from "./ladder";
import { rateLimiter, regionBlocked } from "./limits";
import { roleConfig } from "./models";
import { parseStep, type StepRequest } from "./payloads";
import { promptFor } from "./prompts";

const HEARTBEAT_MS = 10_000;
const MAX_BODY = 700_000; // eight files of 600 lines, the tests, the spec and the plan, with room to spare
const HEADERS = {
  "content-type": "text/event-stream; charset=utf-8",
  "cache-control": "no-cache, no-transform",
  "x-accel-buffering": "no",
};

export interface HandlerDeps { apiKey: () => string | undefined; fetch: typeof fetch; clock: Clock; allow: (key: string, now: number) => boolean }

const encode = ({ type, ...data }: StepEvent) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;

/** Refusals are event streams too, so the client reads every answer the same way. */
function refuse(status: number, kind: StepErrorKind, message: string): Response {
  return new Response(encode({ type: "error", kind, message, failed: [] }), { status, headers: HEADERS });
}

export function createHandler(overrides: Partial<HandlerDeps> = {}) {
  const deps: HandlerDeps = {
    apiKey: () => process.env.GEMINI_API_KEY, fetch: (...args) => fetch(...args), clock: realClock, allow: rateLimiter(), ...overrides,
  };
  return async (request: Request): Promise<Response> => {
    if (regionBlocked(request.headers.get("x-vercel-ip-country"))) {
      return refuse(451, "region", "Google's free tier is not available where you are.");
    }
    const address = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
    if (!deps.allow(address, deps.clock.now())) return refuse(429, "rate", "Too many steps from this address. Wait a few minutes.");

    let body: unknown;
    try {
      if (Number(request.headers.get("content-length")) > MAX_BODY) return refuse(413, "input", "The request is too large.");
      const text = await request.text();
      if (text.length > MAX_BODY) return refuse(413, "input", "The request is too large.");
      body = JSON.parse(text);
    } catch {
      return refuse(400, "input", "The request is not valid JSON.");
    }
    const parsed = parseStep(body);
    if (!parsed.ok) return refuse(400, "input", parsed.message);
    const apiKey = deps.apiKey();
    if (!apiKey) return refuse(500, "server", "The site has no Gemini key set.");
    return new Response(eventStream(parsed.step, apiKey, deps, request.signal), { headers: HEADERS });
  };
}

function eventStream(step: StepRequest, apiKey: string, deps: HandlerDeps, clientGone: AbortSignal): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const abort = new AbortController();
  // Two signs of a client that left: the request's own signal, and cancellation of the response body.
  if (clientGone.aborted) abort.abort();
  else clientGone.addEventListener("abort", () => abort.abort(), { once: true });
  let stopBeat = () => {};
  return new ReadableStream({
    async start(controller) {
      const send = (text: string) => { if (!abort.signal.aborted) try { controller.enqueue(encoder.encode(text)); } catch { abort.abort(); } };
      const beat = () => { send(": still here\n\n"); stopBeat = deps.clock.after(HEARTBEAT_MS, beat); };
      beat();
      try {
        const events = runLadder({
          prompt: promptFor(step.role, step.payload), config: roleConfig(step.role, step.strong), skip: step.skip,
          apiKey, fetch: deps.fetch, clock: deps.clock, signal: abort.signal,
        });
        for await (const event of events) send(encode(event));
      } catch (error) {
        console.error("[step]", error instanceof Error ? error.message : "unknown error");
        send(encode({ type: "error", kind: "server", message: "Something went wrong on the server.", failed: [] }));
      } finally {
        stopBeat();
        try { controller.close(); } catch { /* already cancelled */ }
      }
    },
    cancel() { abort.abort(); stopBeat(); },
  });
}
