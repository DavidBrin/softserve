import { describe, expect, it } from "vitest";
import { createCallStep, nextPacificMidnight } from "@/lib/client";
import { sseParser } from "@/lib/client/sse";
import type { ModelFailure } from "@/lib/client/wire";

const NOW = Date.UTC(2026, 11, 22, 18);
const payload = { request: "a guest list for my party", problems: [] };
const usage = (model: string) => ({ model, inputTokens: 1, outputTokens: 2, ms: 3 });
const ev = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
const done = (model = "a", text = "hé llo") => ev("model", { model, failed: [] }) + ev("text", { delta: text }) + ev("done", { truncated: false, usage: usage(model) });
const error = (kind: string, failed: ModelFailure[] = []) => ev("error", { kind, message: kind, failed });

function stream(body: string, size = 7, status = 200): Response {
  const bytes = new TextEncoder().encode(body);
  return new Response(new ReadableStream({
    start(c) { for (let i = 0; i < bytes.length; i += size) c.enqueue(bytes.slice(i, i + size)); c.close(); },
  }), { status, headers: { "content-type": "text/event-stream" } });
}

function setup(replies: (() => Response | Promise<Response>)[], storage: Pick<Storage, "getItem" | "setItem"> | null = null) {
  const sent: any[] = [];
  const time = { now: NOW };
  const call = createCallStep({
    now: () => time.now, sleep: async () => {}, storage,
    fetch: (async (_u: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return replies[sent.length - 1]!(); }) as typeof fetch,
  });
  return { call, sent, time };
}

describe("sseParser", () => {
  it("gives the same events however the text is cut", () => {
    const text = ": hi\r\n\r\nevent: a\r\ndata: 1\r\ndata: 2\r\n\r\ndata:3\n\n";
    for (let size = 1; size < text.length; size++) {
      const parse = sseParser();
      const out = [];
      for (let i = 0; i < text.length; i += size) out.push(...parse(text.slice(i, i + size)));
      expect(out).toEqual([{ event: "a", data: "1\n2" }, { event: "message", data: "3" }]);
    }
  });
});

describe("nextPacificMidnight", () => {
  it.each([
    ["winter", "2026-12-22T18:00:00Z", "2026-12-23T08:00:00Z"], ["summer", "2026-07-01T06:59:59Z", "2026-07-01T07:00:00Z"],
    ["clocks go forward", "2026-03-08T09:00:00Z", "2026-03-09T07:00:00Z"], ["clocks go back", "2026-11-01T08:00:00Z", "2026-11-02T08:00:00Z"],
  ])("%s", (_n, from, to) => expect(new Date(nextPacificMidnight(Date.parse(from))).toISOString()).toBe(to.replace("Z", ".000Z")));
});

describe("createCallStep", () => {
  it.each([1, 3, 1000])("reads events cut every %i bytes", async (size) => {
    const { call, sent } = setup([() => stream(done(), size)]);
    const seen: string[] = [];
    const models: string[] = [];
    const result = await call("spec", payload, { onText: (t) => seen.push(t), onModel: (m) => models.push(m) });
    expect(result).toEqual({ text: "hé llo", truncated: false, usage: usage("a") });
    expect(seen).toEqual(["hé llo"]);
    expect(models).toEqual(["a"]);
    expect(sent[0]).toEqual({ role: "spec", payload, strong: false, skip: [] });
  });

  it("retries a dropped stream twice, then gives up", async () => {
    const dropped = () => stream(ev("text", { delta: "ha" }));
    const recovered = setup([dropped, () => { throw new TypeError("offline"); }, () => stream(done())]);
    expect((await recovered.call("spec", payload)).text).toBe("hé llo");
    const lost = setup([dropped, dropped, dropped]);
    await expect(lost.call("spec", payload)).rejects.toMatchObject({ kind: "network" });
    expect(lost.sent).toHaveLength(3);
  });

  it.each(["busy", "region", "rate", "input", "blocked", "server"])("passes on %s without retrying", async (kind) => {
    const { call, sent } = setup([() => stream(error(kind), 9, kind === "busy" ? 200 : 400)]);
    await expect(call("spec", payload)).rejects.toMatchObject({ name: "StepError", kind });
    expect(sent).toHaveLength(1);
  });

  it("names plain HTTP failures", async () => {
    await expect(setup([() => new Response("no", { status: 413 })]).call("spec", payload)).rejects.toMatchObject({ kind: "input" });
    await expect(setup([() => new Response("no", { status: 500 })]).call("spec", payload)).rejects.toMatchObject({ kind: "server" });
  });

  it("skips a busy model for 2 minutes and a spent one until midnight Pacific", async () => {
    const reply = () => stream(ev("model", { model: "c", failed: [{ model: "a", why: "busy" }, { model: "b", why: "quota" }] }) + done("c"));
    const { call, sent, time } = setup([reply, () => stream(done("c")), () => stream(done("c")), () => stream(done("c"))]);
    await call("spec", payload);
    await call("spec", payload);
    expect(sent[1].skip.sort()).toEqual(["a", "b"]);
    time.now += 121_000;
    await call("spec", payload);
    expect(sent[2].skip).toEqual(["b"]);
    time.now = nextPacificMidnight(NOW) + 1;
    await call("spec", payload);
    expect(sent[3].skip).toEqual([]);
  });

  it("keeps that memory in storage, and works when storage throws", async () => {
    const saved = new Map<string, string>();
    const storage = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) };
    await expect(setup([() => stream(error("busy", [{ model: "a", why: "quota" }]))], storage).call("spec", payload)).rejects.toThrow();
    const later = setup([() => stream(done())], storage);
    await later.call("spec", payload);
    expect(later.sent[0].skip).toEqual(["a"]);
    const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
    const third = setup([() => stream(error("busy", [{ model: "a", why: "busy" }])), () => stream(done())], broken);
    await expect(third.call("spec", payload)).rejects.toThrow();
    await third.call("spec", payload);
    expect(third.sent[1].skip).toEqual(["a"]);
  });

  it("does not call the day over while a skipped model was only busy", async () => {
    const { call, sent } = setup([() => stream(error("busy", [{ model: "a", why: "busy" }, { model: "b", why: "quota" }])), () => stream(error("quota")), () => stream(done("a"))]);
    await expect(call("spec", payload)).rejects.toMatchObject({ kind: "busy" });
    expect((await call("spec", payload)).usage.model).toBe("a");
    expect(sent.map((s) => [...s.skip].sort())).toEqual([[], ["a", "b"], ["b"]]);
  });

  it("avoids a model for one call only", async () => {
    const { call, sent } = setup([() => stream(done("b")), () => stream(done("a"))]);
    await call("plan", { spec: {} as never, problems: ["x"] }, { strong: true, avoid: "a" });
    await call("plan", { spec: {} as never, problems: [] });
    expect(sent.map((s) => [s.strong, s.skip])).toEqual([[true, ["a"]], [false, []]]);
  });

  it.each(["quota", "busy"])("uses the avoided model after all when the rest end in %s", async (kind) => {
    const failed: ModelFailure[] = [{ model: "b", why: kind as "quota" | "busy" }];
    const { call, sent } = setup([() => stream(error(kind, failed)), () => stream(done("a"))]);
    expect((await call("spec", payload, { avoid: "a" })).usage.model).toBe("a");
    expect(sent.map((s) => s.skip)).toEqual([["a"], ["b"]]);
  });

  it("reports quota once nothing is left", async () => {
    const { call, sent } = setup([() => stream(error("quota", [{ model: "a", why: "quota" }]))]);
    await expect(call("spec", payload)).rejects.toMatchObject({ kind: "quota" });
    expect(sent).toHaveLength(1);
  });

  it("aborts when asked, without retrying", async () => {
    const abort = new AbortController();
    let calls = 0;
    const call = createCallStep({ storage: null, fetch: ((_u: string, init: RequestInit) => {
      calls++;
      return new Promise((_r, reject) => init.signal!.addEventListener("abort", () => reject(new DOMException("x", "AbortError"))));
    }) as typeof fetch });
    const pending = call("spec", payload, { signal: abort.signal });
    abort.abort();
    await expect(pending).rejects.toMatchObject({ kind: "aborted" });
    expect(calls).toBe(1);
  });

  it("treats a connection that goes quiet as dropped", async () => {
    let calls = 0;
    const call = createCallStep({ storage: null, silenceMs: 20, sleep: async () => {}, fetch: (async (_u: string, init: RequestInit) => {
      calls++;
      return new Response(new ReadableStream({ start(c) { init.signal!.addEventListener("abort", () => c.error(new Error("aborted"))); } }), { headers: { "content-type": "text/event-stream" } });
    }) as typeof fetch });
    await expect(call("spec", payload)).rejects.toMatchObject({ kind: "network" });
    expect(calls).toBe(3);
  });
});
