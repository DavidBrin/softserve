import type { CheckLayer, CheckResult, EngineDeps, FileMap, LogEntry, Role, RunState, StepPayloads, TestSuite } from "../types";
import type { RunLocks } from "./locks";

export const ATTEMPTS = 3;
export const MAX_CALLS = 24;
/** From call 22 no new repair or review starts. */
export const LAST_NEW_ROUND_CALL = 21;
export const REPAIR_ROUNDS = 2;

/** One step makes at most one model call, and its result is saved before the next step starts. */
export type StepName =
  | "spec" | "ask" | "plan" | "tests" | "redCheck" | "build" | "checkBatch" | "verify" | "repair" | "judge" | "review" | "package" | "change" | "edit";

export interface KnownTest { id: string; name: string; requirement: string | null; file: string | null; testFile?: string | null }

/** What the engine needs to continue after a reload. Stored with the run, not part of the shared contract. */
export interface Progress {
  step: StepName;
  /** Rejected answers so far at the current gate. */
  attempt: number;
  /** What the next call is told went wrong. */
  problems: string[];
  /** The model behind the last rejected answer. */
  lastModel: string | null;
  /** The best partly valid suite so far. */
  partialTests: TestSuite | null;
  /** Unit tests seen during the red check, so one that later vanishes is noticed. */
  unitTests: KnownTest[];
  batch: number;
  /** Files of the current batch that arrived whole but have not passed yet. */
  candidates: FileMap;
  /** Paths delivered by the last build answer, waiting for their checks. */
  arrived: string[];
  /** True while the one repair round after the review is under way. */
  reviewing: boolean;
  previousAttempt: string;
  dispute: { checkId: string; claim: string } | null;
  refused: string[];
  /** Whether the current round changed the files or removed a wrong test. */
  moved: boolean;
  /** The red check could not run, so hollow tests may be counted. */
  redCheckMissed: boolean;
  /** Why the model side ended early although there was a version to deliver. */
  cutOff: string | null;
  /** The visitor packaged the run before it had finished. */
  packagedEarly: boolean;
}

export type EngineState = RunState & { progress: Progress };

export interface EngineOptions extends EngineDeps {
  singleFile?: (files: FileMap, title: string) => string;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  locks?: RunLocks;
}

export interface Answer { text: string; truncated: boolean; model: string; state: EngineState }
export interface StepIO {
  deps: EngineOptions;
  /** Makes one model call and records it. `last` asks for the strong ladder and avoids the model that just failed. */
  call<R extends Role>(s: EngineState, role: R, payload: StepPayloads[R], last: boolean): Promise<Answer>;
  /** Waits for runner work, giving up at once when the run is stopped. */
  wait<T>(work: Promise<T>): Promise<T>;
  log(s: EngineState, kind: LogEntry["kind"], text: string): EngineState;
}
export type Step = (s: EngineState, io: StepIO) => Promise<EngineState>;

export function newProgress(step: StepName = "spec"): Progress {
  return {
    step, attempt: 0, problems: [], lastModel: null, partialTests: null, unitTests: [], batch: 0, candidates: {}, arrived: [],
    reviewing: false, previousAttempt: "", dispute: null, refused: [], moved: false, redCheckMissed: false, cutOff: null, packagedEarly: false,
  };
}

export function newState(id: string, now: number, message: string, request: string, attachment: RunState["attachment"]): EngineState {
  return {
    version: 1, id, createdAt: now, updatedAt: now, request, message, attachment,
    stage: "spec", status: "running", pauseReason: null, error: null,
    spec: null, plan: null, tests: null, testsHash: null, excluded: [], files: {}, results: [], best: null,
    repairRounds: 0, findings: [], reviewed: false, endedEarly: null, calls: [], log: [], output: null,
    progress: newProgress(), retryAt: null,
  };
}

/** A new run that starts from a finished one. It has its own calls and log, and the old version stays inside it. */
export function editState(old: RunState, id: string, now: number, message: string, request: string, attachment: RunState["attachment"]): EngineState {
  const best = old.best ?? { files: old.files, results: old.results, label: "" };
  return {
    ...newState(id, now, message, request, attachment),
    spec: old.spec, plan: old.plan, tests: old.tests, testsHash: old.testsHash, excluded: old.excluded, files: best.files,
    edit: { number: (old.edit?.number ?? 1) + 1, summary: "", requirements: [], files: [], removed: [] },
    turns: [...(old.turns ?? []), { message: old.message, attachment: old.attachment }],
    previous: { ...old, previous: null }, progress: newProgress("change"),
  };
}

/** Accepts any saved RunState. One without progress continues from what its artifacts show. */
export function adopt(s: RunState): EngineState {
  const saved = (s as Partial<EngineState>).progress;
  return { ...s, retryAt: null, progress: saved ? { ...newProgress(), ...saved } : newProgress(inferStep(s)) };
}
function inferStep(s: RunState): StepName {
  if (!s.spec) return "spec";
  if (!s.plan) return s.spec.questions.length > s.spec.decisions.length ? "ask" : "plan";
  if (!s.tests) return "tests";
  if (s.stage === "tests") return "redCheck";
  if (s.stage === "review" || s.stage === "package") return s.stage;
  return s.stage === "verify" ? "verify" : "build";
}

export function patch(s: EngineState, progress: Partial<Progress>, rest: Partial<RunState> = {}): EngineState {
  return { ...s, ...rest, progress: { ...s.progress, ...progress } };
}
/** Moves to a step that opens a new gate: attempts and problems start again. */
export function enter(s: EngineState, step: StepName, rest: Partial<RunState> = {}): EngineState {
  return patch(s, { step, attempt: 0, problems: [], lastModel: null }, rest);
}
export function fail(s: EngineState, error: string): EngineState {
  return { ...s, status: "failed", pauseReason: null, error };
}

export const outOfCalls = (s: RunState) => s.calls.length >= MAX_CALLS;
export const mayStartRound = (s: RunState) => s.calls.length < LAST_NEW_ROUND_CALL;
export const isLast = (s: EngineState) => s.progress.attempt >= ATTEMPTS - 1;
export const failuresOf = (results: CheckResult[]) => results.filter((r) => r.status === "fail");

const ORDER: CheckLayer[] = ["static", "boot", "unit", "ui", "cli"];
export const byLayer = (a: CheckResult, b: CheckResult) => ORDER.indexOf(a.layer) - ORDER.indexOf(b.layer);

export function sameFiles(a: FileMap, b: FileMap): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}

export function sentence(text: string): string {
  const t = text.trim().replace(/\s+/g, " ");
  const short = t.length > 220 ? `${t.slice(0, 217)}...` : t;
  return /[.!?]$/.test(short) ? short : `${short}.`;
}
export function brief(problems: string[]): string {
  const more = problems.length - 1;
  return sentence(problems[0] ?? "The answer could not be read") + (more > 0 ? ` (${more} more)` : "");
}
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Gates are plain functions over untrusted text; one that throws counts as a rejected answer. */
export function guarded<T>(work: () => T, onError: (message: string) => T): T {
  try { return work(); } catch (e) { return onError(`The answer could not be read: ${e instanceof Error ? e.message : String(e)}`); }
}

/** Counts one rejected answer and carries its problems to the next call. */
export function reject(s: EngineState, io: StepIO, what: string, problems: string[], model: string): EngineState {
  const attempt = s.progress.attempt + 1;
  const next = attempt < ATTEMPTS ? "Trying again." : "No attempts left.";
  const list = problems.length ? problems : ["The answer could not be read"];
  return io.log(patch(s, { attempt, problems: list, lastModel: model }), "gate-fail", `${what} rejected: ${brief(list)} ${next}`);
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
/** cyrb53. It detects accidental change, which is all the suite check needs. */
export function hashSuite(tests: TestSuite): string {
  const text = stable(tests);
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16).padStart(14, "0");
}
