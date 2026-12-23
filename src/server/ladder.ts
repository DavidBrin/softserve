import type { StepEvent, ModelFailure } from "../lib/client/wire";
import { ModelError, streamModel, type ModelEvent } from "./gemini";
import type { RoleConfig } from "./models";
import type { Prompt } from "./prompts";

export interface Clock {
  now(): number;
  /** Calls fn after ms; returns a cancel function. */
  after(ms: number, fn: () => void): () => void;
}
export const realClock: Clock = {
  now: () => Date.now(),
  after: (ms, fn) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); },
};

export const LIMITS = {
  /** No thought and no text for this long: give up on the model. */
  silence: 20_000,
  /** Once it has started thinking or writing, gaps may be longer. */
  gap: 45_000,
  /** The whole ladder must produce its first sign of life within this. */
  firstByte: 75_000,
  /** Finish before the platform's 300 s limit, keeping what was written. */
  total: 285_000,
};

const TIMED_OUT = Symbol("timed out");

/** Resolves to TIMED_OUT if the promise is still pending after ms. */
function within<T>(promise: Promise<T>, ms: number, clock: Clock): Promise<T | typeof TIMED_OUT> {
  return new Promise((resolve, reject) => {
    const cancel = clock.after(Math.max(0, ms), () => resolve(TIMED_OUT));
    promise.then((v) => { cancel(); resolve(v); }, (e) => { cancel(); reject(e); });
  });
}

/**
 * Tries each model in turn until one writes text. After the first text it is committed: a break is then an
 * error for the client to retry, because half an answer cannot be continued by another model.
 */
export async function* runLadder(opts: {
  prompt: Prompt; config: RoleConfig; skip: string[]; apiKey: string;
  fetch: typeof fetch; clock: Clock; signal: AbortSignal;
}): AsyncGenerator<StepEvent> {
  const { prompt, config, clock, signal } = opts;
  const started = clock.now();
  const failed: ModelFailure[] = [];
  let configError = "";
  const fail = (kind: Extract<StepEvent, { type: "error" }>["kind"], message: string): StepEvent =>
    ({ type: "error", kind, message, failed: [...failed] });

  for (const model of config.ladder.filter((m) => !opts.skip.includes(m))) {
    if (signal.aborted) return;
    if (clock.now() - started >= LIMITS.firstByte) break;
    yield { type: "model", model, failed: [...failed] };

    const abort = new AbortController();
    const onAbort = () => abort.abort();
    signal.addEventListener("abort", onAbort, { once: true });
    const stream = streamModel(model, prompt, config, { apiKey: opts.apiKey, fetch: opts.fetch, signal: abort.signal });
    const modelStarted = clock.now();
    let alive = false, wrote = false;
    const done = (truncated: boolean, inputTokens = 0, outputTokens = 0): StepEvent =>
      ({ type: "done", truncated, usage: { model, inputTokens, outputTokens, ms: clock.now() - modelStarted } });

    try {
      for (;;) {
        const now = clock.now();
        const left = LIMITS.total - (now - started);
        if (wrote && left <= 0) { yield done(true); return; }
        const wait = alive ? LIMITS.gap : Math.min(LIMITS.silence, LIMITS.firstByte - (now - started));
        const next = await within<IteratorResult<ModelEvent>>(stream.next(), Math.min(wait, left), clock);
        if (signal.aborted) return;
        if (next === TIMED_OUT) {
          if (wrote && left <= wait) { yield done(true); return; }
          throw new Error("The model went silent.");
        }
        if (next.done) throw new Error("The stream ended early.");
        const event = next.value;
        alive = true;
        if (event.type === "text") {
          wrote = true;
          yield { type: "text", delta: event.delta };
        } else if (event.type === "end") {
          if (!wrote) throw new Error(`The model wrote nothing (${event.finish}).`);
          yield done(event.finish !== "STOP", event.inputTokens, event.outputTokens);
          return;
        }
      }
    } catch (error) {
      if (signal.aborted) return;
      const message = error instanceof Error ? error.message : String(error);
      const reason = error instanceof ModelError ? error.reason : null;
      if (reason === "blocked") { yield fail("blocked", "Gemini declined this request."); return; }
      console.warn(`[step] ${model}: ${reason ?? "dropped"}: ${message.slice(0, 300)}`);
      if (reason === "busy" || reason === "quota") failed.push({ model, why: reason });
      // A model that breaks off mid-answer is avoided on the retry, so another one gets a turn.
      else if (reason === null) failed.push({ model, why: "busy" });
      if (wrote) { yield fail("network", "The connection to Gemini dropped partway."); return; }
      if (reason === "location") { yield fail("server", "Gemini refused the location this site's server runs in."); return; }
      if (reason === "config") configError = message;
    } finally {
      signal.removeEventListener("abort", onAbort);
      abort.abort();
      void stream.return(undefined).catch(() => {});
    }
  }

  if (failed.some((f) => f.why === "busy")) yield fail("busy", "Gemini is busy.");
  else if (configError && !failed.length) yield fail("server", "The site could not use Gemini. This is a fault in the site, not in your request.");
  else yield fail("quota", "Today's free Gemini allowance is used up.");
}
