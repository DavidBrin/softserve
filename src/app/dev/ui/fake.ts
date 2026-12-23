import type { UiDeps } from "@/components/deps";
import { verdict, zipFolder } from "@/lib/engine";
import { checkRequest, readAttachment } from "@/lib/gates";
import { RunElsewhereError, STAGES, type Engine, type FileMap, type Live, type LogEntry, type Role, type RunState, type StageId, type StepErrorKind } from "@/lib/types";
import { PYTHON, WEB, type Fixture } from "./fixtures";

/** A scripted stand-in for the engine, store and runner, behaving as they do. Nothing here calls a model. */
export const SCENARIOS = [
  "live", "empty", "questions", "spec", "plan", "tests", "build", "verify", "repair", "review", "package",
  "web", "python", "partial", "calls", "short-build", "busy", "busy-stuck", "rate", "network", "server", "quota", "quota-early", "region", "blocked", "blocked-late", "elsewhere", "remarks",
  "input", "stopped", "stopped-early", "failed", "failed-late", "reopened", "reopened-done", "reopened-region", "storage",
  "changing", "changed", "change-broke", "change-failed", "change-stopped", "change-reopened",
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

function blank(f: Fixture, message = f.message, attachment: { name: string; text: string } | null = null): RunState {
  const now = Date.now();
  return {
    version: 1, id: `run-${now}-${Math.random().toString(36).slice(2)}`, createdAt: now, updatedAt: now, request: attachment ? `${message}\n\n${attachment.text}` : message, message,
    attachment: attachment && { name: attachment.name, chars: attachment.text.length }, stage: "spec", status: "running", pauseReason: null, error: null,
    spec: null, plan: null, tests: null, testsHash: null, excluded: [], files: {}, results: [], best: null, repairRounds: 0, findings: [], reviewed: false, endedEarly: null, calls: [], log: [], output: null,
  };
}

/** A change to a finished run. The fixture has one version, so only the wording differs. */
function editing(old: RunState, message: string, attachment: { name: string; text: string } | null): RunState {
  const now = Date.now();
  return {
    ...old, id: `${old.id}-e`, createdAt: now, updatedAt: now, message, request: attachment ? `${message}\n\n${attachment.text}` : message, attachment: attachment && { name: attachment.name, chars: attachment.text.length },
    stage: "spec", status: "running", results: [], best: null, repairRounds: 0, findings: [], reviewed: false, calls: [], log: [], output: null,
    edit: { number: (old.edit?.number ?? 1) + 1, summary: "", requirements: [], files: [], removed: [] },
    turns: [...(old.turns ?? []), { message: old.message, attachment: old.attachment }], previous: { ...old, previous: null },
  };
}

/** Fills in what every stage before `stage` would have left behind. */
function upTo(run: RunState, stage: StageId, f: Fixture): RunState {
  const n = at(stage);
  const next: RunState = { ...run, stage, updatedAt: Date.now() };
  if (n > 0 && next.edit) next.edit = { ...next.edit, summary: "A Clear button empties every field.", requirements: ["R1"], files: ["index.html", "src/main.js"] };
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
  const paused = (pauseReason: StepErrorKind, stage: StageId = "review", error: string | null = null): { state: RunState } => ({ state: { ...upTo(run, stage, f), status: "paused", pauseReason, error, retryAt: pauseReason === "quota" ? null : Date.now() + 15_000 } });
  const refused = (pauseReason: StepErrorKind, error: string): RunState => ({ ...run, status: "failed", pauseReason, error });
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
    case "changing": return { state: upTo(editing(finish(run, f), "Add a Clear button", null), "build", f), live: { role: "edit", model: "Gemini 3.8 Flash", text: "=== EDIT: src/main.js ===\n<<<<<<< SEARCH\nold\n=======\nnew" } };
    case "changed": return { state: finish(editing(finish(run, f), "Add a Clear button", null), f) };
    case "change-broke": { const r = finish(editing(finish(run, f), "Add a Clear button", null), f); const results = r.results.map((x) => (x.requirement === "R5" ? { ...x, status: "fail" as const, cause: "assert" as const, detail: "It was empty." } : x)); return { state: { ...r, results, best: { files: f.files, results, label: "first version" } } }; }
    case "change-failed": return { state: { ...editing(finish(run, f), "Send the bill to my friends by email", null), status: "failed", error: "This page cannot send email." } };
    case "change-stopped": return { state: { ...upTo(editing(finish(run, f), "Add a Clear button", null), "build", f), status: "stopped" } };
    case "change-reopened": return { state: null, saved: upTo(editing(finish(run, f), "Add a Clear button", null), "build", f) };
    case "calls": return { state: { ...partial(), endedEarly: "calls", reviewed: false, findings: [] } };
    case "short-build": { const r = finish(run, f); const files = { "index.html": f.files["index.html"] ?? "", "styles.css": f.files["styles.css"] ?? "" }; const s: RunState = { ...r, files, results: [], best: { files, results: [], label: "partial build" }, endedEarly: "build", reviewed: false, findings: [] }; return { state: { ...s, output: folder(s) } }; }
    case "busy": case "rate": case "network": case "server": return paused(name);
    case "busy-stuck": { const { state } = paused("busy"); return { state: state && { ...state, retryAt: null } }; }
    case "quota": return paused("quota");
    case "quota-early": return paused("quota", "plan");
    case "region": return { state: refused("region", "Not available in this region.") };
    case "blocked": return { state: refused("blocked", "The request was blocked.") };
    case "blocked-late": return { state: { ...upTo(run, "review", f), status: "failed", pauseReason: "blocked", error: "The request was blocked." } };
    case "elsewhere": return { state: null, saved: { ...upTo(run, "build", f), status: "running" } };
    case "remarks": { const r = finish(run, f); const results = r.results.map((x, i) => (i === 0 ? { ...x, detail: "An uncaught error came with it: storage is full" } : x)); return { state: { ...r, results, best: { files: f.files, results, label: "final" }, findings: [{ file: "src/main.js", quote: "x", requirement: "R2", severity: "high", problem: "The tip is added twice.", failure: "" }], changedAfterReview: [{ file: "src/main.js", quote: "x", requirement: "R1", severity: "high", problem: "Commas were read as decimals.", failure: "" }], unmatchedFindings: 2 } }; }
    case "input": return { state: refused("input", "Your request has 26,410 characters, attachment included. The limit is 24,000.") };
    case "stopped": return { state: { ...upTo(run, "review", f), status: "stopped" } };
    case "stopped-early": return { state: { ...upTo(run, "tests", f), status: "stopped" } };
    case "failed": return { state: { ...run, status: "failed", error: "The spec had fewer than 3 requirements after 3 tries. Say more about what the program should do." } };
    case "failed-late": return { state: { ...upTo(run, "verify", f), status: "failed", error: "The tests changed after they were written, so no result can be trusted." } };
    case "reopened-region": return { state: null, saved: refused("region", "Not available in this region.") };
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
  let retry: ReturnType<typeof setTimeout> | undefined;
  const watchers = new Set<(s: RunState | null, live: Live) => void>();
  const emit = (s: RunState | null, l: Live = QUIET) => { state = s; live = l; watchers.forEach((w) => w(state, live)); };
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms / speed));

  /** Plays the script from the current stage to the end, unless something else takes a turn. */
  async function play() {
    clearTimeout(retry);
    const mine = ++turn;
    while (state && turn === mine) {
      const stage: StageId = state.stage;
      emit({ ...state, status: "running", pauseReason: null, error: null, retryAt: null });
      const text = liveText(stage, fixture);
      const role = state.edit && stage === "spec" ? "change" : state.edit && stage === "build" ? "edit" : ROLE[stage];
      for (let i = 1; i <= 40; i++) {
        await wait(110);
        if (turn !== mine || !state) return;
        if (role && i % 2 === 0) emit(state, { role, model: "Gemini 3.8 Flash", text: text.slice(0, Math.floor((text.length * i) / 40)) });
        const line = LOG[stage][Math.floor(i / 10) - 1];
        if (line && i % 10 === 0) emit({ ...state, updatedAt: Date.now(), log: [...state.log, { at: Date.now(), stage, kind: line[0], text: line[1] }] }, live);
      }
      if (stage === "spec" && fixture.spec.questions.length && !state.spec) return emit({ ...state, status: "asking", spec: fixture.spec });
      const next = STAGES[at(stage) + (state.edit && stage === "spec" ? 2 : 1)];
      if (!next) return emit(finish(state, fixture));
      emit(upTo(state, next.id, fixture));
    }
  }

  const halt = () => { turn++; clearTimeout(retry); };
  if (state?.retryAt) retry = setTimeout(() => void play(), state.retryAt - Date.now());

  // As in the real engine, start, answer and resume settle when the run comes to rest.
  const engine: Engine = {
    async start(message, attachment) {
      if (state?.status === "running") throw new Error("A build is already running.");
      fixture = /python/i.test(message) ? PYTHON : WEB;
      const checked = checkRequest(message, attachment?.text ?? null);
      const run = blank(fixture, message, attachment);
      if (!checked.ok) return emit({ ...run, status: "failed", pauseReason: "input", error: checked.message });
      emit(run);
      await play();
    },
    async edit(message, attachment) {
      if (!state) return;
      const run = editing(state, message, attachment);
      emit(run);
      await play();
    },
    async undo(from) { const back = (from ?? state)?.previous; if (back) { halt(); saved = null; emit(back); } },
    async answer(answers) {
      if (!state?.spec) return;
      const decisions = state.spec.questions.map((q) => { const def = q.options[q.defaultIndex] ?? ""; const answer = answers[q.id] ?? def; return { question: q.question, answer, byUser: answer !== def }; });
      emit(upTo({ ...state, status: "running", spec: { ...state.spec, decisions } }, "plan", fixture));
      await play();
    },
    stop() { halt(); if (state) emit({ ...state, status: "stopped", pauseReason: null, retryAt: null }); },
    async resume(s) {
      if (name === "elsewhere") throw new RunElsewhereError();
      if (s) state = s;
      if (s && ["asking", "done", "failed"].includes(s.status)) return emit(s);
      if (state && state.status !== "done" && state.status !== "asking") await play();
    },
    async finishNow() { if (state?.best) { halt(); const r = { ...state, status: "done" as const, stage: "package" as const, endedEarly: null }; emit({ ...r, output: folder(r) }); } },
    async clear() { halt(); saved = null; emit(null); },
    state: () => state,
    subscribe(fn) { watchers.add(fn); fn(state, live); return () => watchers.delete(fn); },
  };

  return {
    engine, verdict, zipFolder, preview: page,
    async run(files, args) {
      await wait(500);
      if (!args.length) return { stdout: "", stderr: "usage: main.py [-h] [--month MONTH] file\nmain.py: error: the following arguments are required: file\n", exitCode: 2, timedOut: false };
      if (!files[args[0] ?? ""]) return { stdout: "", stderr: `No file called ${args[0]}\n`, exitCode: 1, timedOut: false };
      return { stdout: "rent            900.00\nfood             41.20\n", stderr: "line 5: bad amount 'abc', skipped\n", exitCode: 0, timedOut: false };
    },
    readAttachment, checkRequest,
    store: { persistent: name !== "storage", latest: async () => saved },
    dispose() { halt(); watchers.clear(); },
  };
}
