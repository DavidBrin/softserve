import type { CheckResult, Finding, Snapshot } from "../types";
import { compareSnapshots } from "./compare";
import { enter, failuresOf, mayStartRound, patch, plural, REPAIR_ROUNDS, type EngineState, type StepIO } from "./state";

/** After a round: keep the better version, then decide what happens next. */
export function settle(s0: EngineState, results: CheckResult[], io: StepIO): EngineState {
  const before = s0.best;
  const round = s0.repairRounds;
  const mine: Snapshot = { files: s0.files, results, label: round ? `after repair ${round}` : "first version" };
  const worse = before !== null && compareSnapshots(mine, before) > 0;
  let s: EngineState;
  if (worse) {
    s = io.log({ ...s0, files: before.files, results: before.results }, "note", "The change made things worse, so it was undone.");
    s = patch(s, { previousAttempt: `${s.progress.previousAttempt} It made more checks fail and was undone.`.trim() });
  } else {
    s = { ...s0, results, best: mine };
  }

  if (s.progress.reviewing) return closeReview(s, worse, io);
  const failed = failuresOf(s.results).length;
  if (!failed) return enter(s, "review");
  if (round >= REPAIR_ROUNDS) return enter(io.log(s, "note", `${plural(failed, "check")} still failing after ${round} repair rounds.`), "review");
  if (round > 0 && !s.progress.moved && !s.progress.problems.length) return enter(io.log(s, "note", "The last repair changed nothing, so repairing stops here."), "review");
  if (!mayStartRound(s)) return stopForCalls(s, io);
  return patch(s, { step: "repair" });
}

export function stopForCalls(s: EngineState, io: StepIO): EngineState {
  return enter(io.log({ ...s, endedEarly: s.endedEarly ?? "calls" }, "note", "Reached the limit of model calls. Packaging the best version so far."), "package");
}

/** No second review runs, so a finding only leaves the open list when the code it quoted is gone. */
function closeReview(s: EngineState, worse: boolean, io: StepIO): EngineState {
  const squash = (t: string) => t.replace(/\s+/g, " ").trim();
  const open = (f: Finding) => f.severity === "low" || worse || squash(s.files[f.file] ?? "").includes(squash(f.quote));
  const changedAfterReview = s.findings.filter((f) => !open(f));
  const next: EngineState = { ...s, findings: s.findings.filter(open), changedAfterReview };
  const high = next.findings.filter((f) => f.severity === "high").length;
  const text = `${plural(changedAfterReview.length, "review finding")} changed in the code, ${high} serious still open.`;
  return patch(enter(io.log(next, "note", text), "package"), { reviewing: false });
}
