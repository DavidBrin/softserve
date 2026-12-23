import type { Clock } from "@/server/ladder";
import type { Plan, Spec } from "@/lib/types";

/** Time moves only when advance() is called. */
export function fakeClock(start = Date.UTC(2026, 11, 22, 18)) {
  let now = start;
  let timers: { at: number; fn: () => void }[] = [];
  const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
  const clock: Clock = {
    now: () => now,
    after: (ms, fn) => { const t = { at: now + ms, fn }; timers.push(t); return () => { timers = timers.filter((x) => x !== t); }; },
  };
  return {
    clock, flush,
    async advance(ms: number) {
      const end = now + ms;
      await flush();
      for (;;) {
        const next = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        timers = timers.filter((t) => t !== next);
        now = Math.max(now, next.at);
        next.fn();
        await flush();
      }
      now = end;
    },
  };
}

export const say = (text: string, extra: object = {}) => ({ candidates: [{ content: { parts: [{ text }] }, ...extra }] });
export const think = (text: string) => ({ candidates: [{ content: { parts: [{ text, thought: true }] } }] });
export const stop = (finishReason = "STOP") => ({
  candidates: [{ finishReason }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 7 },
});

/** An SSE response. With `hang` it stays open after the chunks until the request is aborted. */
export function sse(chunks: object[], opts: { hang?: boolean; signal?: AbortSignal | null } = {}): Response {
  return new Response(new ReadableStream({
    start(c) {
      for (const chunk of chunks) c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\r\n\r\n`));
      if (!opts.hang) c.close();
      else opts.signal?.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError")));
    },
  }), { headers: { "content-type": "text/event-stream" } });
}

export function apiError(code: number, message = "nope", quotaId?: string): Response {
  const details = quotaId ? [{ "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId }] }] : [];
  return Response.json({ error: { code, message, status: code === 429 ? "RESOURCE_EXHAUSTED" : "ERROR", details } }, { status: code });
}

type Reply = (signal: AbortSignal | null | undefined, body: any) => Response | Promise<Response>;
/** Answers per model, in order; records which models were called. */
export function fakeGemini(replies: Record<string, Reply | Reply[]>) {
  const calls: { model: string; url: string; init: RequestInit; body: any }[] = [];
  const used: Record<string, number> = {};
  const fetch = (async (url: string, init: RequestInit) => {
    const model = /models\/([^:]+):/.exec(url)![1]!;
    const body = JSON.parse(String(init.body));
    calls.push({ model, url, init, body });
    const reply = replies[model];
    if (!reply) throw new Error(`no reply set for ${model}`);
    const n = (used[model] = (used[model] ?? 0) + 1);
    return (Array.isArray(reply) ? reply[n - 1]! : reply)(init.signal, body);
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls, models: () => calls.map((c) => c.model) };
}

export const spec: Spec = {
  title: "Guest List", slug: "guest-list", kind: "web", summary: "Keeps a list of guests.",
  requirements: [1, 2, 3].map((n) => ({ id: `R${n}`, statement: `The page must do thing ${n}.`, given: "a", when: "b", then: "c", quote: n === 1 ? "guests" : null, assumption: n === 1 ? null : "assumed" })),
  edgeCases: [{ input: "an empty name", expected: "nothing is added" }],
  nonGoals: ["Sending invitations"],
  questions: [{ id: "q1", question: "How is the list sorted?", why: "order", options: ["By name", "By arrival"], defaultIndex: 0 }],
  decisions: [{ question: "How is the list sorted?", answer: "By arrival", byUser: true }],
};
export const pySpec: Spec = { ...spec, kind: "python" };
export const plan: Plan = {
  approach: "Pure list logic with a thin page.", decisions: [{ what: "Arrays", why: "simple", alternative: "Map" }], visualDirection: "Cream card stock.",
  files: [
    { path: "src/guests.js", purpose: "Rules", pure: true, exports: [{ name: "addGuest", kind: "function", signature: "addGuest(guests, name) -> string[]", behaviour: "Appends." }], imports: [], requirements: ["R1", "R2", "R3"] },
    { path: "index.html", purpose: "Page", pure: false, exports: [], imports: [], requirements: [] },
    { path: "styles.css", purpose: "Look", pure: false, exports: [], imports: [], requirements: [] },
    { path: "src/main.js", purpose: "Wiring", pure: false, exports: [], imports: [{ from: "src/guests.js", names: ["addGuest"] }], requirements: ["R1"] },
  ],
  ui: [{ id: "guest-list", role: "list", purpose: "one <li> per guest" }],
};
