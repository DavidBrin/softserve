import { describe, expect, it, vi } from "vitest";
import type { StepEvent } from "@/lib/client/wire";
import { runLadder } from "@/server/ladder";
import { FAST, STRONG, roleConfig } from "@/server/models";
import { apiError, fakeClock, fakeGemini, say, sse, stop, think } from "./helpers";

vi.spyOn(console, "warn").mockImplementation(() => {});
const [first, second, third] = FAST as [string, string, string];
const good = () => sse([think("hmm"), say("hel"), say("lo"), stop()]);

function start(gemini: ReturnType<typeof fakeGemini>, opts: { skip?: string[]; role?: "judge" | "tests"; signal?: AbortSignal } = {}) {
  const time = fakeClock();
  const events: StepEvent[] = [];
  const finished = (async () => {
    for await (const e of runLadder({
      prompt: { system: "sys", user: "usr" }, config: roleConfig(opts.role ?? "judge", false), skip: opts.skip ?? [], apiKey: "KEY",
      fetch: gemini.fetch, clock: time.clock, signal: opts.signal ?? new AbortController().signal,
    })) events.push(e);
  })();
  return { events, finished, time, text: () => events.map((e) => (e.type === "text" ? e.delta : "")).join(""), last: () => events.at(-1) };
}

describe("ladder", () => {
  it("has the agreed model order", () => {
    expect(STRONG).toEqual(["gemini-3.8-flash", "gemini-helium", "gemini-4-hydrogen", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]);
    expect([...FAST].sort()).toEqual(["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-3.8-flash"]);
    for (const role of ["plan", "build", "repair"] as const) expect(roleConfig(role, false).ladder).toBe(STRONG);
    for (const role of ["spec", "tests", "judge", "review"] as const) {
      expect(roleConfig(role, false).ladder).toBe(FAST);
      expect(roleConfig(role, true).ladder).toBe(STRONG);
    }
  });

  it("streams text, hides thoughts, and reports usage", async () => {
    const gemini = fakeGemini({ [first]: good });
    const run = start(gemini);
    await run.finished;
    expect(run.text()).toBe("hello");
    expect(JSON.stringify(run.events)).not.toContain("hmm");
    expect(run.last()).toEqual({ type: "done", truncated: false, usage: { model: first, inputTokens: 10, outputTokens: 12, ms: 0 } });
  });

  it("sends the key only in the header, thinking on, no sampling settings", async () => {
    const gemini = fakeGemini({ [first]: good });
    await start(gemini).finished;
    const { url, init, body } = gemini.calls[0]!;
    expect(url).toBe(`https://generativelanguage.googleapis.com/v1beta/models/${first}:streamGenerateContent?alt=sse`);
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("KEY");
    expect(url + init.body).not.toContain("KEY");
    expect(body.generationConfig.thinkingConfig.includeThoughts).toBe(true);
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.responseJsonSchema.type).toBe("object");
    expect(Object.keys(body.generationConfig)).not.toEqual(expect.arrayContaining(["temperature"]));
    const text = fakeGemini({ [first]: good });
    await start(text, { role: "tests" }).finished;
    expect(text.calls[0]!.body.generationConfig.responseMimeType).toBeUndefined();
  });

  it("moves on from 429 and 5xx, telling daily quota from per-minute limits", async () => {
    const gemini = fakeGemini({
      [first]: () => apiError(429, "x", "GenerateRequestsPerDayPerProjectPerModel-FreeTier"),
      [second]: () => apiError(429, "x", "GenerateRequestsPerMinutePerProjectPerModel-FreeTier"),
      [third]: good,
    });
    const run = start(gemini);
    await run.finished;
    expect(run.events.filter((e) => e.type === "model").at(-1)).toEqual({
      type: "model", model: third, failed: [{ model: first, why: "quota" }, { model: second, why: "busy" }],
    });
    expect(run.text()).toBe("hello");
  });

  it("ends in quota only when nothing was merely busy", async () => {
    const daily = () => apiError(429, "x", "RequestsPerDay");
    const all = start(fakeGemini({ [first]: daily, [second]: daily }), { skip: [third] });
    await all.finished;
    expect(all.last()).toMatchObject({ type: "error", kind: "quota" });
    const mixed = start(fakeGemini({ [first]: daily, [second]: () => apiError(503), [third]: daily }));
    await mixed.finished;
    expect(mixed.last()).toMatchObject({ type: "error", kind: "busy" });
    const skipped = start(fakeGemini({}), { skip: FAST });
    await skipped.finished;
    expect(skipped.events).toEqual([{ type: "error", kind: "quota", message: expect.any(String), failed: [] }]);
  });

  it("gives up on a silent model after 20 s, but not on one that is thinking", async () => {
    const gemini = fakeGemini({ [first]: (signal) => sse([], { hang: true, signal }), [second]: (signal) => sse([think("...")], { hang: true, signal }) });
    const run = start(gemini);
    await run.time.advance(19_000);
    expect(gemini.models()).toEqual([first]);
    await run.time.advance(2_000);
    expect(gemini.models()).toEqual([first, second]);
    await run.time.advance(30_000);
    expect(gemini.models()).toEqual([first, second]);
    await run.time.advance(60_000);
    await run.finished;
    expect(run.last()).toMatchObject({ type: "error", kind: "busy" });
  });

  it("stops the whole ladder at 75 s without a first byte", async () => {
    const hang = (signal: AbortSignal | null | undefined) => sse([], { hang: true, signal });
    const time = fakeClock();
    const gemini = fakeGemini(Object.fromEntries(STRONG.map((m) => [m, hang])));
    const events: StepEvent[] = [];
    const finished = (async () => {
      for await (const e of runLadder({ prompt: { system: "", user: "" }, config: roleConfig("build", false), skip: [], apiKey: "K", fetch: gemini.fetch, clock: time.clock, signal: new AbortController().signal })) events.push(e);
    })();
    await time.advance(75_000);
    await finished;
    expect(gemini.models()).toEqual(STRONG.slice(0, 4));
    expect(events.at(-1)).toMatchObject({ kind: "busy" });
  });

  it("marks MAX_TOKENS as truncated", async () => {
    const run = start(fakeGemini({ [first]: () => sse([say("half"), stop("MAX_TOKENS")]) }));
    await run.finished;
    expect(run.last()).toMatchObject({ type: "done", truncated: true });
  });

  it.each(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST"])("treats finish reason %s as blocked, without trying another model", async (reason) => {
    const gemini = fakeGemini({ [first]: () => sse([stop(reason)]) });
    const run = start(gemini);
    await run.finished;
    expect(run.last()).toMatchObject({ type: "error", kind: "blocked" });
    expect(gemini.models()).toEqual([first]);
  });

  it("treats a blocked prompt as blocked", async () => {
    const run = start(fakeGemini({ [first]: () => sse([{ promptFeedback: { blockReason: "PROHIBITED_CONTENT" } }]) }));
    await run.finished;
    expect(run.last()).toMatchObject({ type: "error", kind: "blocked" });
  });

  it("tries the next model when one answers with nothing", async () => {
    const run = start(fakeGemini({ [first]: () => sse([think("only this"), stop("MAX_TOKENS")]), [second]: good }));
    await run.finished;
    expect(run.text()).toBe("hello");
  });

  it("reports a stream that breaks after text, and marks the model so the retry uses another", async () => {
    const gemini = fakeGemini({ [first]: () => sse([say("half")]) });
    const run = start(gemini);
    await run.finished;
    expect(run.last()).toMatchObject({ type: "error", kind: "network", failed: [{ model: first, why: "busy" }] });
    expect(gemini.models()).toEqual([first]);
  });

  it("keeps what was written when the time limit nears", async () => {
    const gemini = fakeGemini({ [first]: (signal) => new Response(new ReadableStream({
      async start(c) {
        for (let i = 0; i < 20 && !signal?.aborted; i++) {
          c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(say("x"))}\n\n`));
          await new Promise<void>((r) => run.time.clock.after(30_000, r));
        }
      },
    })) });
    const run = start(gemini);
    await run.time.advance(290_000);
    await run.finished;
    expect(run.last()).toMatchObject({ type: "done", truncated: true });
  });

  it("is a server fault when the key is refused, and never repeats the message", async () => {
    const refused = () => apiError(400, "API key not valid: secret");
    const run = start(fakeGemini({ [first]: refused, [second]: refused, [third]: refused }));
    await run.finished;
    expect(run.last()).toMatchObject({ type: "error", kind: "server" });
    expect(JSON.stringify(run.events)).not.toContain("secret");
  });

  it("stops at once when the client leaves", async () => {
    const abort = new AbortController();
    let upstream: AbortSignal | null | undefined;
    const gemini = fakeGemini({ [first]: (signal) => { upstream = signal; return sse([think("a")], { hang: true, signal }); } });
    const run = start(gemini, { signal: abort.signal });
    await run.time.flush();
    abort.abort();
    await run.finished;
    expect(upstream?.aborted).toBe(true);
    expect(gemini.models()).toEqual([first]);
    expect(run.events.some((e) => e.type === "error")).toBe(false);
  });
});
