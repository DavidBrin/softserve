import type { Gate, Plan, Spec } from "../../types";
import { ATTEMPTS, brief, enter, fail, guarded, isLast, outOfCalls, patch, plural, reject, sentence, type EngineState, type Step, type StepIO } from "../state";

const CUT_OFF = "The answer was cut off before it finished. Make it shorter";
const NO_CALLS = "The run reached its limit of model calls before there was a workable plan.";

export const specStep: Step = async (s0, io) => {
  if (outOfCalls(s0)) return fail(s0, NO_CALLS);
  const a = await io.call({ ...s0, stage: "spec" }, "spec", { request: s0.request, problems: s0.progress.problems }, isLast(s0));
  const gate = guarded<Gate<Spec>>(() => io.deps.gates.checkSpec(a.text, s0.request), (m) => ({ value: null, problems: [m], notes: [] }));
  if (!gate.value || gate.problems.length) return rejected(a.state, io, "Spec", "spec", gate.problems, a);
  const spec: Spec = { ...gate.value, decisions: [] };
  let s = io.log({ ...a.state, spec }, "gate-pass", `Spec accepted: ${plural(spec.requirements.length, "requirement")}.`);
  for (const n of gate.notes) s = io.log(s, "note", sentence(n));
  return enter(s, spec.questions.length ? "ask" : "plan");
};

export const askStep: Step = async (s) => ({ ...s, stage: "spec", status: "asking" });

export function applyAnswers(s: EngineState, answers: Record<string, string>, io: Pick<StepIO, "log">): EngineState {
  if (!s.spec) return s;
  const decisions = s.spec.questions.map((q) => {
    const given = (Object.hasOwn(answers, q.id) ? answers[q.id] ?? "" : "").trim();
    return { question: q.question, answer: given || q.options[q.defaultIndex] || q.options[0] || "No preference", byUser: given !== "" };
  });
  let next: EngineState = { ...s, status: "running", spec: { ...s.spec, decisions } };
  for (const d of decisions) next = io.log(next, "decision", `${sentence(d.question)} ${d.byUser ? "You chose" : "Default used"}: ${sentence(d.answer)}`);
  return enter(next, "plan");
}

export const planStep: Step = async (s0, io) => {
  if (outOfCalls(s0)) return fail({ ...s0, stage: "plan" }, NO_CALLS);
  const spec = s0.spec!;
  const a = await io.call({ ...s0, stage: "plan" }, "plan", { spec, problems: s0.progress.problems }, isLast(s0));
  const gate = guarded<Gate<Plan>>(() => io.deps.gates.checkPlan(a.text, spec), (m) => ({ value: null, problems: [m], notes: [] }));
  if (!gate.value || gate.problems.length) return rejected(a.state, io, "Plan", "plan", gate.problems, a);
  const plan = gate.value;
  let s = io.log({ ...a.state, plan }, "gate-pass", `Plan accepted: ${plural(plan.files.length, "file")}.`);
  for (const d of plan.decisions) s = io.log(s, "decision", sentence(`${d.what}: ${d.why}`));
  for (const n of gate.notes) s = io.log(s, "note", sentence(n));
  return enter(s, "tests");
};

function rejected(s: EngineState, io: StepIO, what: string, noun: string, problems: string[], a: { truncated: boolean; model: string }): EngineState {
  const next = reject(s, io, what, a.truncated ? [CUT_OFF, ...problems] : problems, a.model);
  if (next.progress.attempt < ATTEMPTS) return next;
  return fail(patch(next, {}), `Could not turn this into a workable ${noun} after ${ATTEMPTS} attempts. ${brief(next.progress.problems)}`);
}
