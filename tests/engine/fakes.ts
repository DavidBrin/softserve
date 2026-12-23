import { vi } from "vitest";
import { createEngine, type EngineOptions, type EngineState, type RunLocks } from "@/lib/engine";
import { StepError, type CallStep, type CheckLayer, type CheckResult, type FileMap, type Gates, type Kind, type Plan, type Role, type Runner, type RunState, type Spec, type StepErrorKind, type StepOptions, type Store, type TestSuite } from "@/lib/types";

/* A tiny world: model answers are JSON, and code "fails" a check when a file contains FAIL(<id>). */

export const req = (id: string, extra: Partial<Spec["requirements"][number]> = {}) =>
  ({ id, statement: `It must do ${id}`, given: "a start", when: "used", then: "it works", quote: "make", assumption: null, ...extra });

export function makeSpec(kind: Kind = "web", extra: Partial<Spec> = {}): Spec {
  return {
    title: "Adder", slug: "adder", kind, summary: "Adds numbers.", requirements: [req("R1"), req("R2"), req("R3", { quote: null, assumption: "Whole numbers | only" })],
    edgeCases: [{ input: "nothing", expected: "zero" }], nonGoals: ["Accounts"], questions: [], decisions: [], ...extra,
  };
}
export function makePlan(kind: Kind = "web"): Plan {
  const file = (path: string, pure = false) => ({ path, purpose: `Holds ${path}`, pure, exports: [], imports: [], requirements: ["R1", "R2", "R3"] });
  return {
    approach: "Small modules.", decisions: [{ what: "Plain modules", why: "No build", alternative: "A framework" }], visualDirection: "",
    files: kind === "web" ? [file("src/add.js", true), file("src/view.js"), file("styles.css"), file("index.html"), file("src/main.js")] : [file("add.py", true), file("main.py")],
    ui: kind === "web" ? [{ id: "go", role: "button", purpose: "adds" }, { id: "total", role: "status", purpose: "shows" }] : [],
  };
}
export function makeTests(kind: Kind = "web"): TestSuite {
  return kind === "web"
    ? { files: { "tests/add.test.js": 'test("R1 adds"); test("R2 zero");' }, ui: [{ name: "shows total", requirement: "R3", steps: [{ do: "click", target: "go" }] }], cli: [] }
    : { files: { "tests/test_add.py": "def test_R1_adds(self): pass\ndef test_R2_zero(self): pass" }, ui: [], cli: [{ name: "prints total", requirement: "R3", files: {}, runs: [] }] };
}
const UNIT = /(?:test\("(R\d+) ([^"]*)"|def test_(R\d+)_(\w+))/g;

const parse = (raw: string) => { try { return JSON.parse(raw); } catch { return { problems: ["unreadable"] }; } };
const gate = (raw: string) => { const j = parse(raw); return { value: j.value ?? null, problems: j.problems ?? [], notes: j.notes ?? [] }; };

export function fakeGates(): Gates {
  return {
    readAttachment: () => ({ ok: false, problem: "empty", message: "unused" }),
    checkRequest: (m, a) => (m.length < 12 ? { ok: false, problem: "too-short", message: "Say a little more." } : { ok: true, request: a ? `${m}\n\n${a}` : m }),
    checkSpec: gate, checkPlan: gate, checkTests: gate, checkChange: gate,
    keepTests: (tests, _spec, _plan, changed) => ({ ...tests, ui: tests.ui.filter((c) => !changed.includes(c.requirement)), cli: tests.cli.filter((c) => !changed.includes(c.requirement)) }),
    mergeTests: (a, b) => ({ files: { ...a.files, ...b.files }, ui: [...a.ui, ...b.ui], cli: [...a.cli, ...b.cli] }),
    uncovered: (spec, tests, excluded) => {
      const out = new Set(excluded.map((e) => e.id));
      const units = Object.values(tests.files).flatMap((t) => [...t.matchAll(UNIT)].map((m) => ({ id: m[1] ? `unit:${m[1]} ${m[2]}` : `unit:test_${m[3]}_${m[4]}`, r: m[1] ?? m[3] })));
      const all = [...units, ...tests.ui.map((c) => ({ id: `ui:${c.name}`, r: c.requirement })), ...tests.cli.map((c) => ({ id: `cli:${c.name}`, r: c.requirement }))];
      return spec.requirements.map((r) => r.id).filter((id) => !all.some((c) => c.r === id && !out.has(c.id)));
    },
    makeStubs: () => ({ throwing: { stub: "THROWING" }, sentinel: { stub: "SENTINEL" } }),
    batches: (plan) => { const p = plan.files.map((f) => f.path); const out = []; for (let i = 0; i < p.length; i += 4) out.push(p.slice(i, i + 4)); return out; },
    parseFiles: (raw) => { const j = parse(raw); return { files: j.files ?? {}, truncated: j.truncated ?? [], problems: j.problems ?? [] }; },
    checkCode: (files, written) => ({ problems: Object.fromEntries(written.filter((p) => files[p]!.includes("BAD")).map((p) => [p, ["has a placeholder"]])), notes: [] }),
    inspectWeb: () => [],
    parseRepair: (raw) => ({ rootCause: "", files: {}, edits: [], disputes: [], truncated: [], problems: [], ...parse(raw) }),
    applyRepair: (files, r) => ({ files: { ...files, ...r.files }, problems: r.edits.map((e) => `${e.path}: SEARCH text not found`) }),
    parseVerdict: (raw) => { const j = parse(raw); return typeof j.upheld === "boolean" ? j : null; },
    checkFindings: gate,
  };
}

export function fakeRunner() {
  const seen: string[] = [];
  const result = (files: FileMap, layer: CheckLayer, name: string, requirement: string | null, testFile: string | null = null): CheckResult => {
    const id = `${layer}:${name}`, all = Object.values(files).join("\n");
    const stub = "stub" in files || Object.values(files).every((t) => !t.includes("REAL"));
    const bad = stub ? layer !== "static" && !name.includes("hollow") : all.includes(`FAIL(${id})`);
    return { id, layer, name, requirement, status: bad ? "fail" : "pass", cause: bad ? "assert" : null, detail: bad ? "expected 3, got 4" : "", file: bad ? "src/add.js" : null, ...(testFile && { testFile }) };
  };
  const runner: Runner = {
    async inspect(_k, files) {
      seen.push("inspect");
      return Object.entries(files).filter(([, t]) => t.includes("SYNTAX")).map(([p]) => ({ id: `static:${p}`, layer: "static" as const, name: p, requirement: null, status: "fail" as const, cause: "load" as const, detail: "Unexpected token", file: p }))
        .concat(Object.values(files).some((t) => t.includes("SYNTAX")) ? [] : [{ ...result({ a: "REAL" }, "static", "loads", null), } as never]);
    },
    async unit(_k, files, tests) {
      seen.push("unit");
      return Object.entries(tests).flatMap(([path, text]) => Object.values(files).join().includes(`NOLOAD(${path})`)
        ? [{ id: `unit:${path}`, layer: "unit" as const, name: path, requirement: null, status: "fail" as const, cause: "load" as const, detail: "no such export", file: "src/add.js" }]
        : [...text.matchAll(UNIT)].map((m) => (m[1] ? result(files, "unit", `${m[1]} ${m[2]}`, m[1], path) : result(files, "unit", `test_${m[3]}_${m[4]}`, m[3]!, path))));
    },
    async ui(files, checks) { seen.push("ui"); return [result(files, "boot", "start", null), ...checks.map((c) => result(files, "ui", c.name, c.requirement))]; },
    async cli(files, checks) { seen.push("cli"); return checks.map((c) => result(files, "cli", c.name, c.requirement)); },
    preview: () => "", run: async () => ({ stdout: "", stderr: "", exitCode: 0, timedOut: false }), dispose() {},
  };
  return { runner, seen };
}

export type Reply = object | StepErrorKind | ((payload: any, opts: StepOptions & { avoid?: string }) => object | Promise<object>);
export interface Call { role: Role; payload: any; opts: StepOptions & { avoid?: string } }

/** Answers from a queue per role. An empty queue gives the good answer. */
export function fakeModel(kind: Kind, queue: Partial<Record<Role, Reply[]>> = {}, code: (path: string) => string = (p) => `REAL ${p}`) {
  const calls: Call[] = [];
  const good: Record<Role, (p: any) => object> = {
    spec: () => ({ value: makeSpec(kind) }), plan: () => ({ value: makePlan(kind) }), tests: () => ({ value: makeTests(kind) }),
    build: (p) => ({ files: Object.fromEntries(p.write.map((w: string) => [w, code(w)])) }),
    repair: (p) => ({ rootCause: "A wrong sign", files: Object.fromEntries(Object.keys(p.files).map((f) => [f, `REAL fixed ${f}`])) }),
    judge: () => ({ upheld: false, reason: "The spec says so" }), review: () => ({ value: [] }),
    change: (p) => ({ value: { cannot: "", summary: "It also does R4.", spec: { ...p.spec, requirements: [...p.spec.requirements, req("R4")] }, plan: p.plan, requirements: ["R4"], files: ["src/add.js"], removed: [] } }),
    edit: (p) => ({ files: { [p.write[0]]: `REAL edited ${p.write[0]}` } }),
  };
  const call: CallStep = async (role, payload, opts = {}) => {
    calls.push({ role, payload, opts });
    const model = `model-${calls.length}`;
    opts.onModel?.(model);
    const next = queue[role]?.shift();
    if (typeof next === "string") throw new StepError(next, `Gemini says ${next}`);
    const out = typeof next === "function" ? await next(payload, opts) : next ?? good[role](payload);
    const text = "raw" in out ? String(out.raw) : JSON.stringify(out);
    opts.onText?.(text);
    return { text, truncated: "cut" in out, usage: { model, inputTokens: 1, outputTokens: 1, ms: 1500 } };
  };
  return { call, calls, roles: () => calls.map((c) => c.role) };
}

export function memoryStore() {
  const runs = new Map<string, RunState>();
  const saves: EngineState[] = [];
  const store: Store = {
    async save(s) { runs.set(s.id, structuredClone(s)); saves.push(structuredClone(s) as EngineState); },
    async latest() { return [...runs.values()].sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null; },
    async remove(id) { runs.delete(id); },
  };
  return { store, runs, saves };
}

export function world(kind: Kind = "web", queue: Partial<Record<Role, Reply[]>> = {}, code?: (path: string) => string, extra: Partial<EngineOptions> = {}) {
  const model = fakeModel(kind, queue, code), run = fakeRunner(), memory = memoryStore();
  let t = 1000;
  const engine = createEngine({ gates: fakeGates(), call: model.call, runner: run.runner, store: memory.store, now: () => t++, singleFile: () => "<single>", ...extra });
  const s = () => engine.state() as EngineState;
  return { engine, model, run, memory, s, logs: () => s().log.map((l) => l.text).join("\n") };
}
/** Locks shared by several engines, as tabs of one browser share them. */
export function sharedLocks() {
  const taken = new Set<string>();
  const locks: RunLocks = {
    async hold(id) {
      if (taken.has(id)) return null;
      taken.add(id);
      return async () => { taken.delete(id); };
    },
  };
  return { locks, taken };
}
export const ASK = "make me an adder please";
export const flush = () => vi.advanceTimersByTimeAsync(0);
export function deferred<T>() {
  let resolve!: (v: T) => void, reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}
