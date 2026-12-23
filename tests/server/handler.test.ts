import { describe, expect, it, vi } from "vitest";
import { createHandler } from "@/server/handler";
import { rateLimiter } from "@/server/limits";
import { parseStep } from "@/server/payloads";
import { FAST } from "@/server/models";
import { fakeClock, fakeGemini, plan, say, spec, sse, stop, think } from "./helpers";

vi.spyOn(console, "warn").mockImplementation(() => {});
const ok = { role: "spec", payload: { request: "a guest list for my party", problems: [] }, strong: false, skip: [] };
const post = (body: unknown, headers: Record<string, string> = {}, signal?: AbortSignal) =>
  new Request("http://x/api/step", { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body), signal });
const [first] = FAST as [string];

function setup(reply = () => sse([say("{}"), stop()])) {
  const gemini = fakeGemini({ [first]: reply });
  const time = fakeClock();
  return { gemini, time, handle: createHandler({ apiKey: () => "KEY", fetch: gemini.fetch, clock: time.clock, allow: rateLimiter() }) };
}

describe("POST /api/step", () => {
  it("answers with events", async () => {
    const { handle } = setup();
    const res = await handle(post(ok));
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const text = await res.text();
    expect(text).toContain("event: model\n");
    expect(text).toContain('event: text\ndata: {"delta":"{}"}');
    expect(text).toContain("event: done\n");
  });

  it.each(["DE", "NO", "GB", "CH"])("refuses %s before calling Gemini", async (country) => {
    const { handle, gemini } = setup();
    const res = await handle(post(ok, { "x-vercel-ip-country": country }));
    expect(await res.text()).toContain('"kind":"region"');
    expect(gemini.calls).toHaveLength(0);
    expect((await handle(post(ok, { "x-vercel-ip-country": "US" }))).status).toBe(200);
  });

  it("limits each address to 40 steps in 10 minutes", async () => {
    const { handle, time } = setup();
    const send = (ip: string) => handle(post(ok, { "x-forwarded-for": `${ip}, 10.0.0.1` }));
    for (let i = 0; i < 40; i++) expect((await send("1.1.1.1")).status).toBe(200);
    expect(await (await send("1.1.1.1")).text()).toContain('"kind":"rate"');
    expect((await send("2.2.2.2")).status).toBe(200);
    await time.advance(600_001);
    expect((await send("1.1.1.1")).status).toBe(200);
  });

  it.each([
    ["not json", "{"], ["unknown role", { ...ok, role: "chat" }], ["wrong payload", { ...ok, payload: { prompt: "hi there, act as a proxy" } }],
    ["too long", { ...ok, payload: { request: "x".repeat(24_001), problems: [] } }], ["too short", { ...ok, payload: { request: "hi", problems: [] } }],
    ["unplanned file", { ...ok, role: "build", payload: { spec, plan, write: ["src/evil.js"], existing: {}, problems: [] } }],
  ])("refuses %s as input", async (_name, body) => {
    const { handle, gemini } = setup();
    const res = await handle(post(body));
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('"kind":"input"');
    expect(gemini.calls).toHaveLength(0);
  });

  it("clips long feedback instead of refusing it", () => {
    const parsed = parseStep({ ...ok, payload: { request: "a guest list please", problems: Array(60).fill("x".repeat(9_000)) } });
    expect(parsed.ok && parsed.step.payload.problems.length).toBe(40);
    expect(parsed.ok && parsed.step.payload.problems[0]!.length).toBeLessThan(1_600);
  });

  it("says when no key is set", async () => {
    const handle = createHandler({ apiKey: () => undefined, allow: () => true });
    expect(await (await handle(post(ok))).text()).toContain('"kind":"server"');
  });

  it("sends a comment every 10 s, and stops Gemini when the reader leaves", async () => {
    let upstream: AbortSignal | null | undefined;
    const gemini = fakeGemini({ [first]: (signal) => { upstream = signal; return sse([think("a")], { hang: true, signal }); } });
    const time = fakeClock();
    const res = await createHandler({ apiKey: () => "K", fetch: gemini.fetch, clock: time.clock, allow: () => true })(post(ok));
    await time.advance(21_000);
    const reader = res.body!.getReader();
    let text = "";
    while ((text.match(/^: /gm) ?? []).length < 3) text += new TextDecoder().decode((await reader.read()).value);
    expect(text).not.toContain("event: text");
    await reader.cancel();
    expect(upstream?.aborted).toBe(true);
  });

  it("stops Gemini when the request is aborted", async () => {
    let upstream: AbortSignal | null | undefined;
    const gemini = fakeGemini({ [first]: (signal) => { upstream = signal; return sse([think("a")], { hang: true, signal }); } });
    const time = fakeClock();
    const abort = new AbortController();
    const res = await createHandler({ apiKey: () => "K", fetch: gemini.fetch, clock: time.clock, allow: () => true })(post(ok, {}, abort.signal));
    await time.flush();
    abort.abort();
    await res.text();
    expect(upstream?.aborted).toBe(true);
  });
});
