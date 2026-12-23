import type { FileMap, ParsedRepair, TestSuite } from "../../types";
import { settle, stopForCalls } from "../settle";
import { brief, failuresOf, guarded, mayStartRound, outOfCalls, patch, REPAIR_ROUNDS, sameFiles, sentence, type EngineState, type Step, type StepIO } from "../state";

export const repairStep: Step = async (s0, io) => {
  if (!mayStartRound(s0)) return stopForCalls(s0, io);
  const { gates } = io.deps;
  const spec = s0.spec!, plan = s0.plan!, tests = s0.tests!, p = s0.progress;
  const failures = failuresOf(s0.results);
  const findings = p.reviewing ? s0.findings.filter((f) => f.severity === "high") : [];
  const last = p.reviewing || s0.repairRounds >= REPAIR_ROUNDS - 1;
  const a = await io.call({ ...s0, stage: p.reviewing ? "review" : "verify" }, "repair",
    { spec, plan, files: s0.files, tests, failures, findings, previousAttempt: p.previousAttempt, problems: p.problems }, last);

  const repair = guarded<ParsedRepair>(() => gates.parseRepair(a.text), (m) => ({ rootCause: "", files: {}, edits: [], disputes: [], truncated: [], problems: [m] }));
  const whole: FileMap = { ...repair.files };
  for (const path of repair.truncated) delete whole[path];
  const applied = guarded(() => gates.applyRepair(s0.files, { ...repair, files: whole }, plan), (m) => ({ files: s0.files, problems: [m] }));
  const problems = [...repair.problems, ...repair.truncated.map((path) => `${path}: was cut off, so it was not used`), ...applied.problems];
  const moved = !sameFiles(applied.files, s0.files);
  const changed = Object.keys(applied.files).filter((path) => applied.files[path] !== s0.files[path]);

  const canDispute = (id: string) => failures.some((f) => f.id === id && (f.layer === "unit" || f.layer === "ui" || f.layer === "cli")) && !p.refused.includes(id);
  const dispute = repair.disputes.find((d) => canDispute(d.checkId)) ?? null;
  for (const d of repair.disputes) if (p.refused.includes(d.checkId)) problems.push(`${d.checkId}: this dispute was already refused. Fix the code`);

  const round = s0.repairRounds + 1;
  const cause = repair.rootCause.trim() ? sentence(repair.rootCause) : "No cause given.";
  let s = patch({ ...a.state, files: applied.files, repairRounds: round },
    { problems, moved, dispute, lastModel: a.model, previousAttempt: `Cause given: ${cause} Files changed: ${changed.join(", ") || "none"}.` });
  s = io.log(s, "note", `Repair ${round}: ${cause}${changed.length ? ` Changed ${changed.join(", ")}.` : ""}`);
  if (problems.length) s = io.log(s, "gate-fail", `Part of the repair could not be used: ${brief(problems)}`);
  if (dispute && !outOfCalls(s)) return patch(s, { step: "judge" });
  return conclude(patch(s, { dispute: null }), io);
};

/** Someone who has not seen the code decides whether a disputed test contradicts the spec. */
export const judgeStep: Step = async (s0, io) => {
  const dispute = s0.progress.dispute;
  if (!dispute || outOfCalls(s0)) return conclude(patch(s0, { dispute: null }), io);
  const id = dispute.checkId;
  const file = s0.results.find((r) => r.id === id)?.file ?? null;
  const a = await io.call(s0, "judge", { spec: s0.spec!, plan: s0.plan!, test: testSource(s0.tests!, id, file), claim: dispute.claim, problems: [] }, false);
  const verdict = guarded(() => io.deps.gates.parseVerdict(a.text), () => null);
  if (verdict?.upheld) {
    const without = <T extends { id: string }>(list: T[]) => list.filter((r) => r.id !== id);
    const s: EngineState = {
      ...a.state, results: without(s0.results), best: s0.best && { ...s0.best, results: without(s0.best.results) },
      excluded: [...s0.excluded, { id, why: "disputed", reason: verdict.reason }],
    };
    return conclude(patch(io.log(s, "decision", `The test "${id}" contradicts the spec and was removed: ${sentence(verdict.reason)}`), { dispute: null, moved: true }), io);
  }
  const reason = verdict ? sentence(verdict.reason) : "The judge's answer could not be read.";
  const s = io.log(a.state, "decision", `The test "${id}" stays: ${reason}`);
  const p = s.progress;
  return conclude(patch(s, { dispute: null, refused: [...p.refused, id], problems: [...p.problems, `${id}: the test is right and stays. ${reason} Fix the code`] }), io);
};

/** Runs the checks again only when there is new code to run. */
function conclude(s: EngineState, io: StepIO): EngineState {
  if (s.best && sameFiles(s.files, s.best.files)) return settle(s, s.results, io);
  return patch(s, { step: "verify" });
}

function testSource(tests: TestSuite, id: string, file: string | null): string {
  const ui = tests.ui.find((c) => `ui:${c.name}` === id);
  const cli = tests.cli.find((c) => `cli:${c.name}` === id);
  if (ui ?? cli) return JSON.stringify(ui ?? cli, null, 2);
  const name = id.replace(/^unit:/, "");
  const source = (file && tests.files[file]) ?? Object.values(tests.files).find((t) => t.includes(name)) ?? "";
  return `The test in question: ${name}\n\n${source}`;
}
