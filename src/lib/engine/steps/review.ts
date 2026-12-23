import type { Finding, Gate } from "../../types";
import { stopForCalls } from "../settle";
import { ATTEMPTS, enter, guarded, isLast, mayStartRound, patch, plural, reject, type Step } from "../state";

export const reviewStep: Step = async (s0, io) => {
  if (!mayStartRound(s0)) return stopForCalls({ ...s0, stage: "review" }, io);
  const spec = s0.spec!;
  const a = await io.call({ ...s0, stage: "review" }, "review", { spec, plan: s0.plan!, files: s0.files, results: s0.results, problems: s0.progress.problems }, isLast(s0));
  const gate = guarded<Gate<Finding[]>>(() => io.deps.gates.checkFindings(a.text, s0.files, spec), (m) => ({ value: null, problems: [m], notes: [] }));
  if (!gate.value || gate.problems.length) {
    const s = reject(a.state, io, "Review", gate.problems, a.model);
    return s.progress.attempt < ATTEMPTS ? s : enter(io.log(s, "note", "The review could not be read, so the code counts as not reviewed."), "package");
  }
  const findings = gate.value;
  const high = findings.filter((f) => f.severity === "high").length;
  const unmatched = gate.notes.length; // the gate writes one note per finding it drops
  const found = findings.length ? `Review found ${plural(findings.length, "issue")}, ${high} serious.` : unmatched ? "The review gave no usable findings." : "Review found no issues.";
  let s = io.log({ ...a.state, findings, reviewed: true, unmatchedFindings: unmatched }, unmatched ? "gate-fail" : "gate-pass",
    unmatched ? `${found} ${plural(unmatched, "finding")} dropped, because the code quoted is not in the files.` : found);
  for (const n of gate.notes) s = io.log(s, "note", n);
  if (!high) return enter(s, "package");
  return patch(enter(s, "repair"), { reviewing: true, previousAttempt: "", moved: false, dispute: null });
};
