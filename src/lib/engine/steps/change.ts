import type { Change, Gate, ParsedRepair } from "../../types";
import { deliveredResults } from "../verdict";
import { ATTEMPTS, brief, enter, fail, failuresOf, guarded, hashSuite, isLast, outOfCalls, patch, plural, reject, sameFiles, sentence, type EngineState, type Step } from "../state";

const NO_CALLS = "The change reached its limit of model calls before it was finished.";
/** What was already wrong before the change, so that "fix it" has something to go on. */
function known(s: EngineState): string[] {
  const old = s.previous;
  if (!old) return [];
  return [...failuresOf(deliveredResults(old)).map((r) => `Failing check "${r.name}"${r.requirement ? ` (${r.requirement})` : ""}: ${r.detail}`), ...old.findings.map((f) => `Review of ${f.file}: ${f.problem} ${f.failure}`)].slice(0, 20);
}
const lookOf = (direction: string) => /^\W*(\w+)/.exec(direction)?.[1]?.toLowerCase() ?? "";

/** One call takes the place of spec and plan: it says only what differs, and code merges that in. */
export const changeStep: Step = async (s0, io) => {
  if (outOfCalls(s0)) return fail(s0, NO_CALLS);
  const { gates } = io.deps;
  const spec = s0.spec!, plan = s0.plan!;
  const a = await io.call({ ...s0, stage: "spec" }, "change", { request: s0.request, spec, plan, files: s0.files, known: known(s0), problems: s0.progress.problems }, isLast(s0));
  const gate = guarded<Gate<Change>>(() => gates.checkChange(a.text, s0.request, spec, plan), (m) => ({ value: null, problems: [m], notes: [] }));
  if (!gate.value || gate.problems.length) {
    const s = reject(a.state, io, "Change", a.truncated ? ["The answer was cut off before it finished. Make it shorter", ...gate.problems] : gate.problems, a.model);
    return s.progress.attempt < ATTEMPTS ? s : fail(s, `Could not work out this change after ${ATTEMPTS} attempts. ${brief(s.progress.problems)}`);
  }
  const c = gate.value;
  if (c.cannot) return fail(io.log(a.state, "note", sentence(c.cannot)), sentence(c.cannot));

  // The old checks guard what must not break. Those of changed requirements are written again.
  const tests = gates.keepTests(s0.tests!, c.spec, c.plan, c.requirements);
  const source = Object.values(tests.files).join("\n");
  const there = (id: string) => tests.ui.some((t) => `ui:${t.name}` === id) || tests.cli.some((t) => `cli:${t.name}` === id) || source.includes(id.replace(/^unit:/, ""));
  const files = Object.fromEntries(Object.entries(s0.files).filter(([path]) => !c.removed.includes(path)));
  let s = io.log({
    ...a.state, spec: c.spec, plan: c.plan, files, tests, testsHash: hashSuite(tests),
    excluded: s0.excluded.filter((e) => e.why === "disputed" && there(e.id)),
    edit: { number: s0.edit?.number ?? 2, summary: c.summary, requirements: c.requirements, files: c.files, removed: c.removed, restyle: lookOf(c.plan.visualDirection) !== lookOf(plan.visualDirection) },
  }, "gate-pass", `Change planned: ${plural(c.requirements.length, "requirement")} new or changed, ${plural(c.files.length, "file")} to edit or add.`);
  for (const n of gate.notes) s = io.log(s, "note", sentence(n));
  if (c.requirements.length) return enter(s, "tests");
  return enter(io.log(s, "note", "This change alters no requirement, so it gets no check of its own. The earlier checks still run."), "redCheck");
};

/** Edits the files in place. An answer that does not fit is thrown away whole and asked for again. */
export const editStep: Step = async (s0, io) => {
  if (outOfCalls(s0)) return fail(s0, NO_CALLS);
  const { gates, runner } = io.deps;
  const spec = s0.spec!, plan = s0.plan!, edit = s0.edit!, before = s0.previous!;
  const a = await io.call({ ...s0, stage: "build" }, "edit",
    { request: s0.request, summary: edit.summary, spec, plan, files: s0.files, write: edit.files, restyle: !!edit.restyle, known: known(s0), problems: s0.progress.problems }, isLast(s0));
  const parsed = guarded<ParsedRepair>(() => gates.parseRepair(a.text), (m) => ({ rootCause: "", files: {}, edits: [], disputes: [], truncated: [], problems: [m] }));
  const applied = guarded(() => gates.applyRepair(s0.files, parsed, plan), (m) => ({ files: s0.files, problems: [m] }));
  const files = applied.files;
  const problems = [...parsed.problems, ...applied.problems];
  for (const f of plan.files) if (!Object.hasOwn(files, f.path)) problems.push(`${f.path} is a new file and did not arrive; send it as a whole FILE block.`);
  const idle = !problems.length && !edit.removed.length && sameFiles(files, s0.files);
  if (idle) problems.push("Nothing was changed. Make the change that was asked for.");

  if (!problems.length) {
    // A fault the program already had is left to the checks and the repair rounds; only new ones block the edit.
    const old = new Set<string>();
    const lines = async (map: typeof files, p: typeof plan) => {
      const out: string[] = [];
      for (const [path, list] of Object.entries(gates.checkCode(map, Object.keys(map), p, spec.kind).problems)) for (const text of list) out.push(text.startsWith(path) ? text : `${path}: ${text}`);
      for (const r of await io.wait(runner.inspect(spec.kind, map, p))) if (r.status === "fail") for (const text of (r.detail || r.name).split("\n")) out.push(!r.file || text.startsWith(r.file) ? text : `${r.file}: ${text}`);
      return out;
    };
    for (const text of await lines(before.best?.files ?? before.files, before.plan ?? plan)) old.add(text.replace(/line \d+/g, "line"));
    problems.push(...new Set((await lines(files, plan)).filter((text) => !old.has(text.replace(/line \d+/g, "line")))));
  }
  if (problems.length) {
    const s = reject({ ...a.state, stage: "build" }, io, "Edit", a.truncated ? ["The answer was cut off before it finished", ...problems] : problems, a.model);
    if (s.progress.attempt >= ATTEMPTS && idle) return fail(s, "The AI found nothing to change, so the program may already do this. Say what you see and what you expected instead.");
    return s.progress.attempt < ATTEMPTS ? s : fail(s, `The change could not be fitted into the code after ${ATTEMPTS} attempts. ${brief(s.progress.problems)}`);
  }
  const added = Object.keys(files).filter((p) => !Object.hasOwn(s0.files, p));
  const changed = Object.keys(files).filter((p) => Object.hasOwn(s0.files, p) && files[p] !== s0.files[p]);
  const parts = [changed.length && `Changed ${changed.join(", ")}.`, added.length && `Added ${added.join(", ")}.`, edit.removed.length && `Removed ${edit.removed.join(", ")}.`];
  return enter(patch(io.log({ ...a.state, files }, "gate-pass", parts.filter(Boolean).join(" ")), {}), "verify");
};
