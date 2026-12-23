import { strToU8, zipSync } from "fflate";
import type { UiDeps, VerdictView } from "@/components/deps";
import { STAGES, type Engine, type FileMap, type Live, type LogEntry, type Role, type RunState, type StageId, type StepErrorKind } from "@/lib/types";
import { PYTHON, WEB, type Fixture } from "./fixtures";

/** A scripted stand-in for the engine, runner, gates and packaging. Nothing here calls a model. */
export const SCENARIOS = [
  "live", "empty", "questions", "spec", "plan", "tests", "build", "verify", "repair", "review", "package",
  "web", "python", "partial", "calls", "short-build", "busy", "rate", "network", "server", "quota", "quota-early", "region", "blocked",
  "input", "stopped", "stopped-early", "failed", "reopened", "reopened-done", "storage",
] as const;
export type Scenario = (typeof SCENARIOS)[number];

const QUIET: Live = { role: null, model: null, text: "" };
const ROLE: Record<StageId, Role | null> = { spec: "spec", plan: "plan", tests: "tests", build: "build", verify: null, review: "review", package: null };
const at = (stage: StageId) => STAGES.findIndex((s) => s.id === stage);

const LOG: Record<StageId, [LogEntry["kind"], string][]> = {
  spec: [["call", "Asked for a spec"], ["gate-fail", "R3 quoted words that are not in the request"], ["call", "Asked again with the problem"], ["gate-pass", "8 requirements, each with a quote or an assumption"]],
  plan: [["call", "Asked for a plan"], ["gate-pass", "4 files, no import cycles, every requirement has a file"]],
  tests: [["call", "Asked for tests, without showing any code"], ["gate-pass", "9 checks cover 8 requirements"], ["note", "Every check fails against empty code, as it should"]],
  build: [["call", "Asked for 4 files"], ["gate-pass", "All files arrived whole and parse"]],
  verify: [["note", "Page starts without errors"], ["gate-fail", "1 of 9 checks failed: type letters as the total"], ["call", "Asked for a repair"], ["gate-pass", "9 of 9 checks passed"]],
  review: [["call", "Asked for a review of the finished code"], ["note", "1 low finding, reported only"]],
  package: [["note", "Folder put together"]],
};

function liveText(stage: StageId, f: Fixture): string {
  if (stage === "spec") return JSON.stringify({ requirements: f.spec.requirements });
  if (stage === "plan") return JSON.stringify({ files: f.plan.files.map((x) => ({ path: x.path, purpose: x.purpose })) });
  if (stage === "tests") return `=== CHECKS ===\n${JSON.stringify({ ui: f.results.map((r) => ({ name: r.name })) })}\n=== END CHECKS ===\n${blocks(f.tests.files)}`;
  if (stage === "build") return blocks(f.files);
  if (stage === "review") return JSON.stringify({ findings: f.findings });
  return "";
}
const blocks = (files: FileMap) => Object.entries(files).map(([p, t]) => `=== FILE: ${p} ===\n${t}=== END FILE ===`).join("\n");

function folder(run: RunState): FileMap {
  const files = run.best?.files ?? run.files;
  const web = run.spec?.kind === "web";
  return {
    ...files, ...run.tests?.files,
    "README.md": `# ${run.spec?.title}\n\n${run.spec?.summary}\n`, "SPEC.md": `# Spec\n\n${run.spec?.requirements.map((r) => `- ${r.id}: ${r.statement}`).join("\n")}\n`, "REPORT.md": "# Report\n",
    ...(web ? { "package.json": `{\n  "type": "module",\n  "scripts": { "test": "node --test" }\n}\n`, "open-me.html": page(files) } : { "tests/__init__.py": "" }),
  };
}

/** Enough inlining for the fixture. The real preview comes from the runner. */
function page(files: FileMap): string {
  const script = [files["src/split.js"], files["src/main.js"]].join("\n").replace(/^import .*$/gm, "").replace(/^export /gm, "");
  return (files["index.html"] ?? "").replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${files["styles.css"]}</style>`).replace(/<script type="module".*<\/script>/, () => `<script type="module">${script}</script>`);
}

function verdict(run: RunState): VerdictView {
  const results = run.best?.results ?? run.results;
  const out = new Set(run.excluded.map((x) => x.id));
  const byRequirement: VerdictView["byRequirement"] = {};
  for (const r of run.spec?.requirements ?? []) {
    const mine = results.filter((x) => x.requirement === r.id && !out.has(x.id) && x.status !== "skipped");
    byRequirement[r.id] = !mine.length ? "not checked" : mine.every((x) => x.status === "pass") ? "passed" : "failed";
  }
  const all = Object.values(byRequirement);
  return { passed: all.filter((x) => x === "passed").length, total: all.length, byRequirement };
}

function blank(f: Fixture, message = f.message, attachment: { name: string; text: string } | null = null): RunState {
  const now = Date.now();
  return {
    version: 1, id: `run-${now}-${Math.random().toString(36).slice(2)}`, createdAt: now, updatedAt: now, request: attachment ? `${message}\n\n${attachment.text}` : message, message,
    attachment: attachment && { name: attachment.name, chars: attachment.text.length }, stage: "spec", status: "running", pauseReason: null, error: null,
    spec: null, plan: null, tests: null, testsHash: null, excluded: [], files: {}, results: [], best: null, repairRounds: 0, findings: [], reviewed: false, endedEarly: null, calls: [], log: [], output: null,
  };
}

/** Fills in what every stage before `stage` would have left behind. */
function upTo(run: RunState, stage: StageId, f: Fixture): RunState {
  const n = at(stage);
  const next: RunState = { ...run, stage, updatedAt: Date.now() };
  if (n > 0) next.spec ??= { ...f.spec, decisions: f.spec.questions.map((q) => ({ question: q.question, answer: q.options[q.defaultIndex] ?? "", byUser: false })) };
  if (n > 1) next.plan = f.plan;
  if (n > 2) next.tests = f.tests;
  if (n > 3) { next.files = f.files; next.best = { files: f.files, results: [], label: "first build" }; }
  if (n > 4) { next.results = f.results; next.best = { files: f.files, results: f.results, label: "after repair 1" }; next.repairRounds = 1; }
  if (n > 5) { next.findings = f.findings; next.reviewed = true; }
  next.log = STAGES.slice(0, n).flatMap((s, i) => LOG[s.id].map(([kind, text], j) => ({ at: next.createdAt + i * 21_000 + j * 4_000, stage: s.id, kind, text })));
  next.calls = STAGES.slice(0, n).flatMap((s) => { const role = ROLE[s.id]; return role ? [{ role, model: role === "plan" || role === "build" ? "Gemini 3.8 Flash" : "Gemini 3.5 Flash-Lite", inputTokens: 900, outputTokens: 1400, ms: 21_000 }] : []; });
  return next;
}
const finish = (run: RunState, f: Fixture): RunState => { const r = upTo(run, "package", f); return { ...r, status: "done", output: folder(r), log: [...r.log, { at: Date.now(), stage: "package", kind: "note", text: "Folder put together" }] }; };

function preset(name: Scenario): { state: RunState | null; saved?: RunState; live?: Live } {
  const f = name === "python" ? PYTHON : WEB;
  const run = { ...blank(f), createdAt: Date.now() - 130_000 };
  const live = (stage: StageId, share: number): Live => { const t = liveText(stage, f); return { role: ROLE[stage], model: "Gemini 3.8 Flash", text: t.slice(0, Math.floor(t.length * share)) }; };
  const paused = (pauseReason: StepErrorKind, stage: StageId = "review", error: string | null = null): { state: RunState } => ({ state: { ...upTo(run, stage, f), status: "paused", pauseReason, error } });
  const partial = (): RunState => {
    const r = finish(run, f);
    const results = r.results.map((x) => (x.requirement === "R5" ? { ...x, status: "fail" as const, cause: "assert" as const, detail: "Expected #problem to contain “number”. It was empty." } : x));
    return { ...r, results, best: { files: f.files, results, label: "after repair 2" }, repairRounds: 2, excluded: [{ id: "ui:layout has no fixed width", why: "hollow", reason: "It only looked for the page itself." }, { id: "unit:R4 rounds down for one person", why: "disputed", reason: "The spec says shares round up." }] };
  };
  switch (name) {
    case "live": case "empty": case "storage": return { state: null };
    case "questions": return { state: { ...run, status: "asking", spec: f.spec, log: LOG.spec.map(([kind, text]) => ({ at: Date.now(), stage: "spec", kind, text })) } };
    case "spec": return { state: run, live: live("spec", 0.6) };
    case "plan": return { state: upTo(run, "plan", f), live: live("plan", 0.7) };
    case "tests": return { state: upTo(run, "tests", f), live: live("tests", 0.5) };
    case "build": return { state: upTo(run, "build", f), live: live("build", 0.78) };
    case "verify": { const r = upTo(run, "verify", f); return { state: { ...r, results: f.results.slice(0, 5), log: [...r.log, { at: Date.now(), stage: "verify", kind: "note", text: "Page starts without errors" }, { at: Date.now(), stage: "verify", kind: "note", text: "Running 9 checks" }] } }; }
    case "repair": { const r = upTo(run, "verify", f); return { state: r, live: { role: "repair", model: "Gemini 3.8 Flash", text: `ROOT CAUSE: the message is never cleared\n=== FILE: src/main.js ===\n${f.files["src/main.js"]?.slice(0, 700)}` } }; }
    case "review": return { state: upTo(run, "review", f), live: live("review", 0.8) };
    case "package": return { state: upTo(run, "package", f) };
    case "web": case "python": return { state: finish(run, f) };
    case "partial": return { state: partial() };
    case "calls": return { state: { ...partial(), endedEarly: "calls", reviewed: false, findings: [] } };
    case "short-build": { const r = finish(run, f); const files = { "index.html": f.files["index.html"] ?? "", "styles.css": f.files["styles.css"] ?? "" }; const s: RunState = { ...r, files, results: [], best: { files, results: [], label: "partial build" }, endedEarly: "build", reviewed: false, findings: [] }; return { state: { ...s, output: folder(s) } }; }
    case "busy": case "rate": case "network": case "server": return paused(name);
    case "quota": return paused("quota");
    case "quota-early": return paused("quota", "plan");
    case "region": return paused("region", "spec");
    case "blocked": return paused("blocked", "spec");
    case "input": return paused("input", "spec", "The request is 26,410 characters with the attachment. The limit is 24,000.");
    case "stopped": return { state: { ...upTo(run, "review", f), status: "stopped" } };
    case "stopped-early": return { state: { ...upTo(run, "tests", f), status: "stopped" } };
    case "failed": return { state: { ...run, status: "failed", error: "The spec had fewer than 3 requirements after 3 tries. Say more about what the program should do." } };
    case "reopened": return { state: null, saved: { ...upTo(run, "build", f), status: "running" } };
    case "reopened-done": return { state: null, saved: finish(run, f) };
  }
}

export function createFake(name: Scenario = "live", speed = 1): UiDeps {
  const first = preset(name);
  let state = first.state;
  let live = first.live ?? QUIET;
  let saved = first.saved ?? null;
  let fixture = name === "python" ? PYTHON : WEB;
  let turn = 0;
  const watchers = new Set<(s: RunState | null, live: Live) => void>();
  const emit = (s: RunState | null, l: Live = QUIET) => { state = s; live = l; watchers.forEach((w) => w(state, live)); };
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms / speed));

  /** Plays the script from the current stage to the end, unless something else takes a turn. */
  async function play() {
    const mine = ++turn;
    while (state && turn === mine) {
      const stage: StageId = state.stage;
      emit({ ...state, status: "running", pauseReason: null, error: null });
      const text = liveText(stage, fixture);
      const role = ROLE[stage];
      for (let i = 1; i <= 40; i++) {
        await wait(110);
        if (turn !== mine || !state) return;
        if (role && i % 2 === 0) emit(state, { role, model: "Gemini 3.8 Flash", text: text.slice(0, Math.floor((text.length * i) / 40)) });
        const line = LOG[stage][Math.floor(i / 10) - 1];
        if (line && i % 10 === 0) emit({ ...state, updatedAt: Date.now(), log: [...state.log, { at: Date.now(), stage, kind: line[0], text: line[1] }] }, live);
      }
      if (stage === "spec" && fixture.spec.questions.length && !state.spec) return emit({ ...state, status: "asking", spec: fixture.spec });
      const next = STAGES[at(stage) + 1];
      if (!next) return emit(finish(state, fixture));
      emit(upTo(state, next.id, fixture));
    }
  }

  const engine: Engine = {
    async start(message, attachment) { fixture = /python/i.test(message) ? PYTHON : WEB; emit(blank(fixture, message, attachment)); void play(); },
    async answer(answers) {
      if (!state?.spec) return;
      const decisions = state.spec.questions.map((q) => { const def = q.options[q.defaultIndex] ?? ""; const answer = answers[q.id] ?? def; return { question: q.question, answer, byUser: answer !== def }; });
      emit(upTo({ ...state, status: "running", spec: { ...state.spec, decisions } }, "plan", fixture));
      void play();
    },
    stop() { turn++; if (state) emit({ ...state, status: "stopped", pauseReason: null }); },
    async resume(s) { if (s) state = s; void play(); },
    async finishNow() { turn++; if (state) { const r = { ...state, status: "done" as const, stage: "package" as const, endedEarly: null }; emit({ ...r, output: folder(r) }); } },
    async clear() { turn++; saved = null; emit(null); },
    state: () => state,
    subscribe(fn) { watchers.add(fn); fn(state, live); return () => watchers.delete(fn); },
  };

  return {
    engine, verdict, preview: page,
    async run(files, args) {
      await wait(500);
      if (!args.length) return { stdout: "", stderr: "usage: main.py [-h] [--month MONTH] file\nmain.py: error: the following arguments are required: file\n", exitCode: 2, timedOut: false };
      if (!files[args[0] ?? ""]) return { stdout: "", stderr: `No file called ${args[0]}\n`, exitCode: 1, timedOut: false };
      return { stdout: "rent            900.00\nfood             41.20\n", stderr: "line 5: bad amount 'abc', skipped\n", exitCode: 0, timedOut: false };
    },
    readAttachment(files) {
      const f = files[0];
      if (files.length > 1) return { ok: false, problem: "too-many-files", message: "Attach one file at a time." };
      if (!f || !/\.(txt|md|markdown|json|ya?ml|csv)$/i.test(f.name)) return { ok: false, problem: "wrong-type", message: `${f?.name} is not a plain-text type softserve reads. Attach a .txt, .md, .json, .yaml or .csv file.` };
      if (!f.bytes.length) return { ok: false, problem: "empty-file", message: `${f.name} is empty. Attach a file with text in it.` };
      try { if (f.bytes.includes(0)) throw 0; return { ok: true, name: f.name, text: new TextDecoder("utf-8", { fatal: true }).decode(f.bytes) }; }
      catch { return { ok: false, problem: "not-text", message: `${f.name} is not plain text inside. Save it as UTF-8 text and attach it again.` }; }
    },
    checkRequest(message, attachment) {
      const request = [message.trim(), attachment].filter(Boolean).join("\n\n");
      if (!request) return { ok: false, problem: "empty", message: "Describe what the program should do first." };
      if (request.length < 12) return { ok: false, problem: "too-short", message: "That is too short to build from. Say what it does and who uses it." };
      if (request.length > 24_000) return { ok: false, problem: "too-long", message: `That is ${request.length.toLocaleString("en-US")} characters with the attachment. Cut it to 24,000 or fewer.` };
      return { ok: true, request };
    },
    async latest() { return saved; },
    async forget() { saved = null; },
    zip: (r) => zipSync({ [r.spec?.slug ?? "softserve"]: Object.fromEntries(Object.entries(r.output ?? {}).map(([p, t]) => [p, strToU8(t)])) }),
    storageFailed: () => name === "storage",
    dispose() { turn++; watchers.clear(); },
  };
}
