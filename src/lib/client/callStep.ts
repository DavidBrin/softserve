import { StepError, type CallStep, type Role, type StepErrorKind, type StepOptions, type StepResult } from "../types";
import { skipMemory } from "./skipMemory";
import { sseParser } from "./sse";
import type { StepEvent } from "./wire";

export interface CallStepOptions {
  url?: string;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
  /** The server sends something every 10 s; longer silence than this means the connection is dead. */
  silenceMs?: number;
}

const RETRIES = 2;

function browserStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

function statusKind(status: number): StepErrorKind {
  if (status === 429) return "rate";
  if (status === 451) return "region";
  if (status === 502 || status === 503 || status === 504) return "network";
  return status >= 500 ? "server" : "input";
}

export function createCallStep(opts: CallStepOptions = {}): CallStep {
  const url = opts.url ?? "/api/step";
  const doFetch: typeof fetch = opts.fetch ?? ((...args) => globalThis.fetch(...args));
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const silenceMs = opts.silenceMs ?? 35_000;
  const memory = skipMemory(opts.storage === undefined ? browserStorage() : opts.storage);

  async function once(role: Role, payload: unknown, skip: string[], o: StepOptions): Promise<StepResult> {
    const connection = new AbortController();
    const stop = () => connection.abort();
    o.signal?.addEventListener("abort", stop, { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const alive = () => { clearTimeout(timer); timer = setTimeout(stop, silenceMs); };
    try {
      alive();
      const response = await doFetch(url, {
        method: "POST", headers: { "content-type": "application/json" }, signal: connection.signal,
        body: JSON.stringify({ role, payload, strong: o.strong ?? false, skip }),
      });
      if (!response.body || !response.headers.get("content-type")?.includes("text/event-stream")) {
        throw new StepError(response.ok ? "server" : statusKind(response.status), `The server answered with status ${response.status}.`);
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const parse = sseParser();
      let text = "";
      for (;;) {
        alive();
        const { done, value } = await reader.read();
        for (const raw of parse(done ? decoder.decode() : decoder.decode(value, { stream: true }))) {
          const event = { type: raw.event, ...JSON.parse(raw.data) } as StepEvent;
          if (event.type === "model") {
            memory.remember(event.failed ?? [], now());
            o.onModel?.(event.model);
          } else if (event.type === "text") {
            text += event.delta;
            o.onText?.(text);
          } else if (event.type === "done") {
            return { text, truncated: event.truncated, usage: event.usage };
          } else if (event.type === "error") {
            memory.remember(event.failed ?? [], now());
            throw new StepError(event.kind, event.message);
          }
        }
        if (done) throw new StepError("network", "The connection dropped partway.");
      }
    } catch (error) {
      if (o.signal?.aborted) throw new StepError("aborted", "Stopped.");
      if (error instanceof StepError) throw error;
      throw new StepError("network", "The connection dropped.");
    } finally {
      clearTimeout(timer);
      o.signal?.removeEventListener("abort", stop);
      connection.abort();
    }
  }

  return async (role, payload, o = {}) => {
    // The model whose last answer failed its gate. Skipped for this call only, never remembered.
    const rejected = o.avoid;
    let drops = 0;
    // Set once avoiding models left nothing: "all" tries the busy ones too, "rejected" only the rejected one.
    let secondLook: "all" | "rejected" | null = null;
    for (;;) {
      if (o.signal?.aborted) throw new StepError("aborted", "Stopped.");
      const spent = memory.active(now(), "quota");
      const busy = memory.active(now(), "busy");
      // Busy models and the rejected one are only worth avoiding while something else is left.
      const avoid = secondLook === "all" ? [] : secondLook === "rejected" || !rejected ? busy : [...busy, rejected];
      const soft = [...new Set(avoid)].filter((m) => !spent.includes(m));
      try {
        return await once(role, payload, [...spent, ...soft], o);
      } catch (error) {
        if (!(error instanceof StepError)) throw error;
        if (error.kind === "network" && drops < RETRIES) {
          drops += 1;
          await sleep(1_000 * drops);
        } else if (error.kind === "quota" && soft.length > 0) {
          secondLook = "all";
        } else if (error.kind === "busy" && !secondLook && rejected && soft.includes(rejected) && !busy.includes(rejected)) {
          secondLook = "rejected";
        } else throw error;
      }
    }
  };
}
