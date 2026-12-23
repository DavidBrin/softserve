import type { CheckResult, Gate, RunState, TestSuite } from "../../types";
import { htmlShell, silentMain } from "../shell";
import { ATTEMPTS, enter, guarded, hashSuite, isLast, outOfCalls, patch, plural, reject, sentence, type EngineState, type KnownTest, type Step, type StepIO } from "../state";

const EMPTY: TestSuite = { files: {}, ui: [], cli: [] };

export const testsStep: Step = async (s0, io) => {
  const spec = s0.spec!, plan = s0.plan!;
  if (outOfCalls(s0)) return accept({ ...s0, stage: "tests" }, io, s0.progress.partialTests ?? EMPTY, []);
  const a = await io.call({ ...s0, stage: "tests" }, "tests", { spec, plan, problems: s0.progress.problems }, isLast(s0));
  const gate = guarded<Gate<TestSuite>>(() => io.deps.gates.checkTests(a.text, spec, plan), (m) => ({ value: null, problems: [m], notes: [] }));
  if (gate.value && !gate.problems.length) return accept(a.state, io, gate.value, gate.notes);

  const kept = better(a.state, io, gate.value, a.state.progress.partialTests);
  const problems = a.truncated ? ["The answer was cut off before it finished. Write fewer, shorter tests", ...gate.problems] : gate.problems;
  const s = reject(patch(a.state, { partialTests: kept }), io, "Tests", problems, a.model);
  if (s.progress.attempt < ATTEMPTS) return s;
  return accept(io.log(s, "note", "Continuing with the tests that are valid."), io, kept ?? EMPTY, kept === gate.value ? gate.notes : []);
};

function better(s: EngineState, io: StepIO, fresh: TestSuite | null, old: TestSuite | null): TestSuite | null {
  if (!fresh || !old) return fresh ?? old;
  const missing = (t: TestSuite) => io.deps.gates.uncovered(s.spec!, t, []).length;
  return missing(fresh) <= missing(old) ? fresh : old;
}

function accept(s: EngineState, io: StepIO, tests: TestSuite, notes: string[]): EngineState {
  let next: EngineState = { ...s, tests, testsHash: hashSuite(tests), excluded: [] };
  const parts = [plural(Object.keys(tests.files).length, "unit test file")];
  if (s.spec!.kind === "web") parts.push(plural(tests.ui.length, "page check"));
  else parts.push(plural(tests.cli.length, "command-line check"));
  next = io.log(next, "gate-pass", `Tests ready: ${parts.join(", ")}.`);
  for (const n of notes) next = io.log(next, "note", sentence(n));
  return patch(enter(next, "redCheck"), { partialTests: null });
}

/** Runs every check against a program that does nothing. Whatever passes proves nothing and is set aside. */
export const redCheckStep: Step = async (s0, io) => {
  const spec = s0.spec!, plan = s0.plan!, tests = s0.tests!;
  const { gates, runner } = io.deps;
  const hollow = new Set<string>();
  const known = new Map<string, KnownTest>();

  if (Object.keys(tests.files).length) {
    const stubs = gates.makeStubs(plan, spec.kind);
    const throwing = await io.wait(runner.unit(spec.kind, stubs.throwing, tests.files));
    const sentinel = await io.wait(runner.unit(spec.kind, stubs.sentinel, tests.files));
    const alsoPass = passing(sentinel);
    for (const id of passing(throwing)) if (alsoPass.has(id)) hollow.add(id);
    for (const r of [...throwing, ...sentinel]) {
      if (r.cause !== "load") known.set(r.id, { id: r.id, name: r.name, requirement: r.requirement, file: r.file });
    }
  }
  if (spec.kind === "web" && tests.ui.length) for (const id of passing(await io.wait(runner.ui(htmlShell(plan), tests.ui)), "ui")) hollow.add(id);
  if (spec.kind === "python" && tests.cli.length) for (const id of passing(await io.wait(runner.cli(silentMain(), tests.cli)), "cli")) hollow.add(id);

  const excluded: RunState["excluded"] = [...hollow].map((id) => ({ id, why: "hollow", reason: "It passes even when nothing is implemented." }));
  let s: EngineState = { ...s0, stage: "tests", excluded };
  s = hollow.size
    ? io.log(s, "gate-fail", `${plural(hollow.size, "test")} passed against an empty program and will not count: ${[...hollow].join("; ")}.`)
    : io.log(s, "gate-pass", "No test passes against an empty program.");
  for (const id of gates.uncovered(spec, tests, excluded)) s = io.log(s, "note", `${id} has no usable test, so it will be reported as not checked.`);
  return patch(enter(s, "build"), { unitTests: [...known.values()], batch: 0, candidates: {}, arrived: [] });
};

function passing(results: CheckResult[], layer?: CheckResult["layer"]): Set<string> {
  return new Set(results.filter((r) => r.status === "pass" && (!layer || r.layer === layer)).map((r) => r.id));
}
