import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEngine, type EngineState } from "@/lib/engine";
import { RunElsewhereError, type Live, type RunState } from "@/lib/types";
import { ASK, deferred, fakeGates, fakeModel, fakeRunner, flush, makePlan, makeSpec, memoryStore, sharedLocks, world } from "./fakes";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const failing = (p: string) => `REAL ${p}${p === "src/add.js" ? " FAIL(unit:R1 adds)" : ""}`;

describe("stop", () => {
  it("aborts the call at once and ignores its late answer", async () => {
    const late = deferred<object>();
    const w = world("web", { plan: [() => late.promise] });
    const done = w.engine.start(ASK, null);
    await flush();
    expect(w.s()).toMatchObject({ status: "running", stage: "plan" });
    const signal = w.model.calls[1]!.opts.signal!;
    w.engine.stop();
    expect(w.s().status).toBe("stopped");
    expect(signal.aborted).toBe(true);
    await done;
    const before = w.engine.state();
    late.resolve({ value: { files: [] } });
    w.model.calls[1]!.opts.onText!("late text");
    await flush();
    expect(w.engine.state()).toBe(before);
    expect(w.s()).toMatchObject({ plan: null, status: "stopped" });
    expect((await w.memory.store.latest())!.status).toBe("stopped");
    await w.engine.resume();
    expect(w.model.roles()).toEqual(["spec", "plan", "plan", "tests", "build", "build", "review"]);
    expect(w.s().status).toBe("done");
  });
  it("works while the runner hangs, and when stopped and resumed in one tick", async () => {
    const w = world();
    w.run.runner.inspect = () => new Promise(() => {});
    const done = w.engine.start(ASK, null);
    await flush();
    expect(w.s().progress.step).toBe("checkBatch");
    w.engine.stop();
    await done;
    w.run.runner.inspect = fakeRunner().runner.inspect;
    const again = w.engine.resume();
    w.engine.stop();
    const third = w.engine.resume();
    await Promise.all([again, third]);
    expect(w.s().status).toBe("done");
    expect(w.model.roles()).toEqual(["spec", "plan", "tests", "build", "build", "review"]);
  });
  it("refuses a second start while running", async () => {
    const hold = deferred<object>();
    const w = world("web", { spec: [() => hold.promise] });
    const first = w.engine.start(ASK, null);
    await expect(w.engine.start(ASK, null)).rejects.toThrow("already running");
    hold.resolve({ value: makeSpec() });
    await first;
    expect(w.s().status).toBe("done");
  });
  it("clear forgets the run even mid-call", async () => {
    const w = world("web", { plan: [() => new Promise(() => {})] });
    void w.engine.start(ASK, null);
    await flush();
    await w.engine.clear();
    await flush();
    expect(w.engine.state()).toBeNull();
    expect(w.memory.runs.size).toBe(0);
  });
  it("keeps only the newest run in the store", async () => {
    const w = world();
    await w.engine.start(ASK, null);
    await w.engine.start(ASK, null);
    expect([...w.memory.runs.keys()]).toEqual([w.s().id]);
  });
});

describe("resume after a reload", () => {
  it.each(["web", "python"] as const)("continues a %s run from every saved step without repeating a call", async (kind) => {
    const id = kind === "web" ? "unit:R1 adds" : "unit:test_R1_adds";
    const queue = () => ({
      spec: [{ value: makeSpec(kind, { questions: [{ id: "Q1", question: "Which?", why: "", options: ["A"], defaultIndex: 0 }] }) }],
      repair: [{ disputes: [{ checkId: id, claim: "no" }] }],
    });
    const code = (p: string) => `REAL ${p}${p.includes("add") ? ` FAIL(${id})` : ""}`;
    const full = world(kind, queue(), code);
    await full.engine.start(ASK, null);
    await full.engine.answer({});
    const expected = full.model.roles();
    expect(expected).toContain("judge");
    const steps = new Set<string>();
    for (const saved of full.memory.saves.filter((s) => s.status === "running" || s.status === "asking")) {
      steps.add(saved.progress.step);
      const q = queue();
      if (saved.calls.some((c) => c.role === "repair")) q.repair = [];
      const w = world(kind, q, code);
      await w.engine.resume(structuredClone(saved));
      if (w.s().status === "asking") await w.engine.answer({});
      expect([...saved.calls.map((c) => c.role), ...w.model.roles()]).toEqual(expected);
      expect(w.s().status).toBe("done");
      expect(w.s().results).toEqual(full.s().results);
      expect(w.s().output!["src/add.js"]).toBe(full.s().output!["src/add.js"]);
    }
    expect([...steps].sort()).toEqual(["ask", "build", "checkBatch", "judge", "package", "plan", "redCheck", "repair", "review", "spec", "tests", "verify"]);
  });
  it("does not start work for a finished run, and accepts one saved without engine progress", async () => {
    const full = world();
    await full.engine.start(ASK, null);
    const w = world();
    await w.engine.resume(full.s());
    expect(w.s().status).toBe("done");
    expect(w.model.calls).toHaveLength(0);
    const { progress: _p, retryAt: _r, ...plain } = full.memory.saves.find((s) => s.progress.step === "tests")! as EngineState;
    const v = world();
    await v.engine.resume(plain as RunState);
    expect(v.model.roles()).toEqual(["tests", "build", "build", "review"]);
  });
});

describe("step errors", () => {
  it.each(["busy", "rate", "server"] as const)("%s retries by itself after 10 and 30 s, then waits", async (kind) => {
    const w = world("web", { plan: [kind, kind, kind] });
    await w.engine.start(ASK, null);
    expect(w.s()).toMatchObject({ status: "paused", pauseReason: kind, stage: "plan" });
    expect(w.s().retryAt).toBeGreaterThan(0);
    expect(w.logs()).toContain("Trying again in 10 s.");
    for (const [ms, calls] of [[9_999, 2], [1, 3], [30_000, 4], [600_000, 4]] as const) {
      await vi.advanceTimersByTimeAsync(ms);
      expect(w.model.calls).toHaveLength(calls);
    }
    expect(w.s()).toMatchObject({ status: "paused", retryAt: null });
    await w.engine.resume();
    expect(w.s()).toMatchObject({ status: "done", pauseReason: null, error: null });
    expect(w.s().calls).toHaveLength(6);
  });
  it("network waits at once, because the client has already retried", async () => {
    const w = world("web", { plan: ["network"] });
    await w.engine.start(ASK, null);
    expect(w.s()).toMatchObject({ status: "paused", pauseReason: "network", retryAt: null });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(w.model.calls).toHaveLength(2);
  });
  it("starts the delays again after a success", async () => {
    const w = world("web", { plan: ["busy"], tests: ["busy"] });
    await w.engine.start(ASK, null);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(w.s()).toMatchObject({ status: "paused", stage: "tests" });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(w.s().status).toBe("done");
  });
  it("quota stays paused, and what exists can be downloaded", async () => {
    const w = world("web", { repair: ["quota"] }, failing);
    await w.engine.start(ASK, null);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(w.s()).toMatchObject({ status: "paused", pauseReason: "quota" });
    await w.engine.finishNow();
    expect(w.s()).toMatchObject({ status: "done", reviewed: false });
    expect(w.s().output!["REPORT.md"]).toContain("packaged before the process had finished");
    expect(w.s().output!["REPORT.md"]).toContain("2 of 3 requirements");
  });
  it.each(["region", "blocked", "input"] as const)("%s ends the run", async (kind) => {
    const w = world("web", { spec: [kind] });
    await w.engine.start(ASK, null);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(w.s()).toMatchObject({ status: "failed", pauseReason: kind });
    expect(w.model.calls).toHaveLength(1);
  });
  it("aborted becomes stopped", async () => {
    const w = world("web", { spec: ["aborted"] });
    await w.engine.start(ASK, null);
    expect(w.s()).toMatchObject({ status: "stopped", pauseReason: null });
  });
  it("stop cancels a waiting retry", async () => {
    const w = world("web", { spec: ["busy"] });
    await w.engine.start(ASK, null);
    w.engine.stop();
    await vi.advanceTimersByTimeAsync(100_000);
    expect(w.s().status).toBe("stopped");
    expect(w.model.calls).toHaveLength(1);
  });
  it("a runner that breaks pauses the run instead of losing it", async () => {
    const w = world();
    w.run.runner.unit = async () => { throw new Error("Python did not load"); };
    await w.engine.start(ASK, null);
    expect(w.s()).toMatchObject({ status: "paused", pauseReason: "server", error: "Python did not load." });
  });
  it("shows an unusable request without saving it", async () => {
    const w = world();
    await w.engine.start("hi", null);
    expect(w.s()).toMatchObject({ status: "failed", pauseReason: "input", error: "Say a little more.", message: "hi" });
    expect(w.memory.runs.size).toBe(0);
    await w.engine.resume();
    expect(w.model.calls).toHaveLength(0);
  });
  it("finishNow does nothing before there is a snapshot", async () => {
    const w = world("web", { plan: ["quota"] });
    await w.engine.start(ASK, null);
    await w.engine.finishNow();
    expect(w.s().status).toBe("paused");
  });
});

describe("two tabs", () => {
  function tabs(first: Parameters<typeof world>[1] = {}, second: Parameters<typeof world>[1] = {}) {
    const { locks, taken } = sharedLocks(), { store, runs } = memoryStore();
    let t = 1;
    const extra = { locks, store, now: () => t++ };
    return { a: world("web", first, undefined, extra), b: world("web", second, undefined, extra), store, runs, taken };
  }
  it("refuses to drive a run another tab is driving, and changes nothing", async () => {
    const hold = deferred<object>();
    const { a, b, store, taken } = tabs({ plan: [() => hold.promise] });
    const done = a.engine.start(ASK, null);
    await flush();
    const saved = structuredClone(await store.latest())!;
    await expect(b.engine.resume(structuredClone(saved))).rejects.toBeInstanceOf(RunElsewhereError);
    expect(b.engine.state()).toBeNull();
    expect(b.model.calls).toHaveLength(0);
    expect(await store.latest()).toEqual(saved);
    hold.resolve({ value: makePlan() });
    await done;
    expect(a.s().status).toBe("done");
    await flush();
    expect(taken.size).toBe(0);
  });
  it("keeps the lock while a retry is pending and gives it up after stop", async () => {
    const { a, b, store } = tabs({ plan: ["busy"] });
    await a.engine.start(ASK, null);
    const saved = (await store.latest())!;
    await expect(b.engine.resume(saved)).rejects.toBeInstanceOf(RunElsewhereError);
    a.engine.stop();
    await flush();
    await b.engine.resume((await store.latest())!);
    expect(b.s().status).toBe("done");
  });
  it("continues from the newer copy when another tab got further", async () => {
    const { a, b, store } = tabs({ plan: ["quota"] });
    await a.engine.start(ASK, null);
    await b.engine.resume((await store.latest())!);
    expect(b.s().status).toBe("done");
    await a.engine.resume();
    expect(a.s().status).toBe("done");
    expect(a.model.calls).toHaveLength(2);
    a.engine.stop();
    expect((await store.latest())!.status).toBe("done");
  });
  it("never brings back a run that another tab deleted", async () => {
    const hold = deferred<object>();
    const { a, b, runs } = tabs({ plan: [() => hold.promise] });
    const done = a.engine.start(ASK, null);
    await flush();
    await b.engine.clear(); // "Start over" on the run it found in the store
    expect(runs.size).toBe(0);
    hold.resolve({ value: makePlan() });
    await done;
    expect(a.s().status).toBe("done");
    expect(runs.size).toBe(0);
  });
  it("stop works while the lock is still being asked for", async () => {
    const gate = deferred<() => Promise<void>>();
    const w = world("web", { plan: ["quota"] }, undefined, {});
    await w.engine.start(ASK, null);
    const slow = world("web", {}, undefined, { locks: { hold: () => gate.promise } });
    const resuming = slow.engine.resume(w.s());
    slow.engine.stop();
    const released = vi.fn(async () => {});
    gate.resolve(released);
    await resuming;
    await flush();
    expect(slow.model.calls).toHaveLength(0);
    expect(released).toHaveBeenCalledOnce();
  });
  it("builds anyway when locks do not work", async () => {
    const w = world("web", {}, undefined, { locks: { hold: async () => { throw new Error("SecurityError"); } } });
    await w.engine.start(ASK, null);
    expect(w.s().status).toBe("done");
  });
  it("uses the browser's locks by default", async () => {
    const asked: string[] = [];
    let free = true;
    vi.stubGlobal("navigator", { locks: { async request(name: string, _o: object, fn: (l: object | null) => unknown) { asked.push(name); return fn(free ? {} : null); } } });
    const w = world("web", { plan: ["quota"] });
    await w.engine.start(ASK, null);
    expect(asked[0]).toContain(w.s().id);
    free = false;
    await expect(w.engine.resume()).rejects.toBeInstanceOf(RunElsewhereError);
    expect(w.s().status).toBe("paused");
    vi.unstubAllGlobals();
  });
});

describe("subscribe", () => {
  it("gives a new object per change and stops when unsubscribed", async () => {
    const w = world();
    const states: unknown[] = [];
    let other = 0;
    const off = w.engine.subscribe((s) => { if (s !== states.at(-1)) states.push(s); });
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    w.engine.subscribe(() => { other++; throw new Error("bad listener"); });
    await w.engine.start(ASK, null);
    expect(new Set(states).size).toBe(states.length);
    expect(states.length).toBeGreaterThan(8);
    off();
    const [seen, before] = [states.length, other];
    await w.engine.clear();
    expect(states).toHaveLength(seen);
    expect(other).toBeGreaterThan(before);
    quiet.mockRestore();
  });
  it("limits live text to about ten updates a second and shows the last one", async () => {
    const hold = deferred<object>();
    const w = world("web", { spec: [() => hold.promise] });
    const texts: Live[] = [];
    w.engine.subscribe((_, live) => { if (live.text) texts.push(live); });
    const done = w.engine.start(ASK, null);
    await flush();
    const { onText } = w.model.calls[0]!.opts;
    for (let i = 1; i <= 100; i++) { onText!("x".repeat(i)); await vi.advanceTimersByTimeAsync(10); }
    await vi.advanceTimersByTimeAsync(100);
    expect(texts.length).toBeLessThanOrEqual(12);
    expect(texts.length).toBeGreaterThanOrEqual(9);
    expect(texts.at(-1)).toEqual({ role: "spec", model: "model-1", text: "x".repeat(100) });
    hold.resolve({ value: makeSpec() });
    await done;
  });
});

it("a store that fails never stops the build, and each step is saved before the next", async () => {
  const model = fakeModel("web"), gates = fakeGates(), runner = fakeRunner().runner;
  const broken = createEngine({ gates, runner, call: model.call, store: { save: async () => { throw new Error("full"); }, latest: async () => null, remove: async () => {} } });
  await broken.start(ASK, null);
  expect(broken.state()!.status).toBe("done");

  const memory = memoryStore(), order: string[] = [];
  const save = memory.store.save;
  memory.store.save = async (s) => { await Promise.resolve(); order.push(`saved ${s.calls.length}`); await save(s); };
  const slow = createEngine({ gates, runner, store: memory.store, call: (role, p, o) => { order.push(`call ${role}`); return fakeModel("web").call(role, p, o); } });
  await slow.start(ASK, null);
  expect(order.indexOf("saved 1")).toBeLessThan(order.indexOf("call plan"));
  expect(order.indexOf("saved 2")).toBeLessThan(order.indexOf("call tests"));
});
