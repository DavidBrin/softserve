/** The contract every slice builds against. Change it only through the orchestrating session. */

export type Kind = "web" | "python";
export type FileMap = Record<string, string>;

export interface Requirement {
  id: string; // R1, R2, ...
  statement: string; // contains "must"
  given: string;
  when: string;
  then: string;
  /** Exact words from the request, or null when it rests on an assumption. */
  quote: string | null;
  assumption: string | null;
}
export interface Question { id: string; question: string; why: string; options: string[]; defaultIndex: number }
export interface Spec {
  title: string;
  slug: string; // [a-z0-9-], names the folder
  kind: Kind;
  summary: string;
  requirements: Requirement[];
  edgeCases: { input: string; expected: string }[];
  nonGoals: string[];
  questions: Question[];
  /** Added by code from answers or defaults, never by the model. */
  decisions: { question: string; answer: string; byUser: boolean }[];
}

export interface PlannedExport { name: string; signature: string; behaviour: string }
export interface PlannedFile {
  path: string;
  purpose: string;
  /** True when the module touches neither the DOM nor stdin/stdout, so it can be unit tested. */
  pure: boolean;
  exports: PlannedExport[];
  imports: { from: string; names: string[] }[]; // from = project path
  requirements: string[];
}
export interface UiElement { id: string; role: string; purpose: string } // id = DOM id
export interface Plan {
  approach: string;
  visualDirection: string; // "" for python
  files: PlannedFile[];
  ui: UiElement[]; // [] for python
}

export type UiStep =
  | { do: "click"; target: string }
  | { do: "type"; target: string; text: string }
  | { do: "select"; target: string; value: string }
  | { do: "press"; target: string; key: string }
  | { do: "expectText"; target: string; contains: string }
  | { do: "expectValue"; target: string; equals: string }
  | { do: "expectVisible"; target: string }
  | { do: "expectHidden"; target: string }
  | { do: "expectCount"; target: string; css: string; count: number }
  | { do: "wait"; ms: number };
export interface UiCheck { name: string; requirement: string; steps: UiStep[] }
/** python: run the entry point with these args/stdin and look at stdout. */
export interface CliCheck { name: string; requirement: string; args: string[]; stdin: string; stdoutContains: string[] }
export interface TestSuite { files: FileMap; ui: UiCheck[]; cli: CliCheck[] }

export type CheckLayer = "static" | "unit" | "boot" | "ui" | "cli";
export interface CheckResult {
  id: string; // stable across runs, e.g. "unit:R2 rejects an empty title"
  layer: CheckLayer;
  name: string;
  requirement: string | null;
  status: "pass" | "fail" | "disputed";
  detail: string;
  file: string | null;
}
export interface Finding { file: string; quote: string; requirement: string | null; severity: "high" | "low"; problem: string; failure: string }

export type Role = "spec" | "plan" | "tests" | "build" | "repair" | "judge" | "review";
export type StepErrorKind = "busy" | "quota" | "region" | "rate" | "input" | "blocked" | "network" | "aborted" | "server";
export class StepError extends Error {
  constructor(public kind: StepErrorKind, message: string) { super(message); this.name = "StepError" }
}
/** Typed payload per role. The server owns every prompt; the client can only send these fields. */
export interface StepPayloads {
  spec: { request: string; problems: string[] };
  plan: { spec: Spec; problems: string[] };
  tests: { spec: Spec; plan: Plan; problems: string[] };
  build: { spec: Spec; plan: Plan; write: string[]; existing: FileMap; problems: string[] };
  repair: { spec: Spec; plan: Plan; files: FileMap; tests: TestSuite; failures: CheckResult[]; findings: Finding[]; previousAttempt: string };
  judge: { spec: Spec; plan: Plan; test: string; claim: string };
  review: { spec: Spec; plan: Plan; files: FileMap; results: CheckResult[] };
}
export interface StepUsage { model: string; inputTokens: number; outputTokens: number; ms: number }
export interface StepResult { text: string; truncated: boolean; usage: StepUsage }
export interface StepOptions { signal?: AbortSignal; strong?: boolean; onText?: (soFar: string) => void; onModel?: (model: string) => void }
export type CallStep = <R extends Role>(role: R, payload: StepPayloads[R], opts?: StepOptions) => Promise<StepResult>;

/** Runs generated code in the isolated frame. Implementations never throw for a failing program. */
export interface Runner {
  /** kind-specific syntax, import and export checks that need a real parser. */
  inspect(kind: Kind, files: FileMap, plan: Plan): Promise<CheckResult[]>;
  unit(kind: Kind, files: FileMap, tests: FileMap): Promise<CheckResult[]>;
  /** web only: starts the app, captures errors, then runs each check in a fresh start. */
  ui(files: FileMap, checks: UiCheck[]): Promise<CheckResult[]>;
  cli(files: FileMap, checks: CliCheck[]): Promise<CheckResult[]>;
  dispose(): void;
}

export type StageId = "spec" | "plan" | "tests" | "build" | "verify" | "review" | "package";
export const STAGES: { id: StageId; label: string }[] = [
  { id: "spec", label: "Write the spec" },
  { id: "plan", label: "Plan the files" },
  { id: "tests", label: "Write the tests" },
  { id: "build", label: "Write the code" },
  { id: "verify", label: "Run and repair" },
  { id: "review", label: "Review" },
  { id: "package", label: "Package" },
];
export interface LogEntry { at: number; stage: StageId; kind: "gate-pass" | "gate-fail" | "call" | "decision" | "note"; text: string }
export interface Snapshot { files: FileMap; results: CheckResult[]; label: string }
export interface RunState {
  version: 1;
  id: string;
  createdAt: number;
  updatedAt: number;
  request: string;
  attachment: { name: string; chars: number } | null;
  stage: StageId;
  status: "running" | "asking" | "paused" | "done" | "failed";
  pauseReason: StepErrorKind | null;
  error: string | null;
  spec: Spec | null;
  plan: Plan | null;
  tests: TestSuite | null;
  testsHash: string | null;
  files: FileMap;
  results: CheckResult[];
  best: Snapshot | null;
  repairRounds: number;
  findings: Finding[];
  reviewed: boolean;
  calls: (StepUsage & { role: Role })[];
  log: LogEntry[];
  output: FileMap | null; // the packaged folder
}
/** UI-only, never persisted. */
export interface Live { role: Role | null; model: string | null; text: string }
