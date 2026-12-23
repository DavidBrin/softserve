import type { FileMap, ParsedFiles } from "../../types";
import { ATTEMPTS, enter, guarded, isLast, outOfCalls, patch, plural, reject, sentence, type EngineState, type Step, type StepIO } from "../state";

/** Asks for the files of the current batch that are still missing or wrong. */
export const buildStep: Step = async (s0, io) => {
  const spec = s0.spec!, plan = s0.plan!, p = s0.progress;
  const batch = io.deps.gates.batches(plan)[p.batch];
  const s: EngineState = { ...s0, stage: "build" };
  if (!batch) return finish(s, io);
  if (outOfCalls(s)) return cutShort(io.log(s, "note", "Reached the limit of model calls while writing the code."), "calls");

  const write = batch.filter((path) => !Object.hasOwn(s.files, path));
  if (!write.length) return enter(patch(s, { batch: p.batch + 1, candidates: {}, arrived: [] }), "build");
  const a = await io.call(s, "build", { spec, plan, write, existing: s.files, problems: p.problems }, isLast(s));
  const parsed = guarded<ParsedFiles>(() => io.deps.gates.parseFiles(a.text, write), (m) => ({ files: {}, truncated: [], problems: [m] }));
  const arrived = write.filter((path) => Object.hasOwn(parsed.files, path) && !parsed.truncated.includes(path));
  const candidates: FileMap = { ...p.candidates };
  for (const path of arrived) candidates[path] = parsed.files[path]!;
  const unexplained = write.filter((path) => !arrived.includes(path) && !parsed.problems.some((text) => text.includes(path)));
  const missing = unexplained.map((path) => `${path}: ${parsed.truncated.includes(path) || a.truncated ? "was cut off" : "did not arrive"}`);
  return patch(a.state, { step: "checkBatch", candidates, arrived, problems: [...missing, ...parsed.problems], lastModel: a.model });
};

/** Checks what arrived. Good files are kept; only the others are asked for again. */
export const checkBatchStep: Step = async (s0, io) => {
  const spec = s0.spec!, plan = s0.plan!, p = s0.progress;
  const { gates, runner } = io.deps;
  const batch = gates.batches(plan)[p.batch] ?? [];
  const trial: FileMap = { ...s0.files };
  for (const path of p.arrived) trial[path] = p.candidates[path]!;

  const wrong: Record<string, string[]> = {};
  const add = (path: string, text: string) => { (wrong[path] ??= []).push(text); };
  if (p.arrived.length) {
    for (const [path, list] of Object.entries(gates.checkCode(trial, p.arrived, plan, spec.kind).problems)) for (const text of list) add(path, text);
    for (const r of await io.wait(runner.inspect(spec.kind, trial, plan))) {
      if (r.status === "fail" && r.file && p.arrived.includes(r.file)) add(r.file, r.detail || r.name);
    }
  }
  const good = p.arrived.filter((path) => !wrong[path]?.length);
  const files: FileMap = { ...s0.files };
  const candidates: FileMap = { ...p.candidates };
  for (const path of good) { files[path] = trial[path]!; delete candidates[path]; }
  const s: EngineState = patch({ ...s0, stage: "build", files }, { step: "build", candidates, arrived: [] });

  if (batch.every((path) => Object.hasOwn(files, path))) {
    let next = io.log(s, "gate-pass", `Wrote ${batch.join(", ")}.`);
    for (const text of p.problems) next = io.log(next, "note", sentence(text));
    return enter(patch(next, { batch: p.batch + 1, candidates: {} }), "build");
  }
  const problems = [...p.problems];
  for (const [path, list] of Object.entries(wrong)) for (const text of list) problems.push(text.startsWith(path) ? text : `${path}: ${text}`);
  const next = reject(s, io, "Code", problems, p.lastModel ?? "");
  return next.progress.attempt < ATTEMPTS ? next : cutShort(next, "build");
};

function finish(s: EngineState, io: StepIO): EngineState {
  const { notes } = io.deps.gates.checkCode(s.files, Object.keys(s.files), s.plan!, s.spec!.kind);
  let next = io.log(s, "gate-pass", `All ${plural(Object.keys(s.files).length, "file")} written.`);
  for (const n of notes) next = io.log(next, "note", sentence(n));
  return enter(next, "verify");
}

/** Out of attempts or calls: keep every file that arrived whole and find out what works. */
function cutShort(s: EngineState, why: "build" | "calls"): EngineState {
  const files = { ...s.progress.candidates, ...s.files };
  return patch(enter(s, "verify"), { candidates: {}, arrived: [] }, { files, best: { files, results: [], label: "unfinished build" }, endedEarly: s.endedEarly ?? why });
}
