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
  /** Changes made to the first version, oldest first. A later one wins over anything it contradicts. */
  changes?: { request: string; summary: string }[];
}

export interface PlannedExport { name: string; kind: "function" | "class" | "const"; signature: string; behaviour: string }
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
  /** 1 to 4 real design choices, shown in the report. */
  decisions: { what: string; why: string; alternative: string }[];
  visualDirection: string; // "" for python
  files: PlannedFile[];
  ui: UiElement[]; // [] for python
}

/** target = a planned DOM id. css/nth narrow to a descendant; nth counts from 0. */
export interface Target { target: string; css?: string; nth?: number }
export type UiStep =
  | ({ do: "click" } & Target)
  | ({ do: "type"; text: string } & Target)
  | ({ do: "select"; value: string } & Target)
  | ({ do: "press"; key: string } & Target)
  | ({ do: "expectText"; contains: string } & Target)
  | ({ do: "expectNoText"; contains: string } & Target)
  | ({ do: "expectValue"; equals: string } & Target)
  | ({ do: "expectVisible" } & Target)
  | ({ do: "expectHidden" } & Target)
  | { do: "expectCount"; target: string; css: string; count: number }
  | { do: "reload" } // restarts the page, keeps stored data
  | { do: "wait"; ms: number };
export interface UiCheck { name: string; requirement: string; steps: UiStep[] }
export interface CliRun { args: string[]; stdin: string; stdoutContains: string[]; /** must not be printed */ stdoutLacks?: string[]; stderrContains: string[]; exitCode: number | null }
/** python: the runs share one working folder, seeded with `files`. */
export interface CliCheck { name: string; requirement: string; files: FileMap; runs: CliRun[] }
export interface TestSuite { files: FileMap; ui: UiCheck[]; cli: CliCheck[] }

export type CheckLayer = "static" | "unit" | "boot" | "ui" | "cli";
export interface CheckResult {
  id: string; // "<layer>:<name>", stable across runs
  layer: CheckLayer;
  name: string;
  requirement: string | null;
  status: "pass" | "fail" | "skipped";
  /** Why it failed. "load" = the module or test file never ran. null unless failed. */
  cause: "assert" | "throw" | "load" | "timeout" | null;
  /** May be non-empty on a pass, e.g. an uncaught error alongside it. Show it. */
  detail: string;
  /** The source file at fault, when known. */
  file: string | null;
  /** unit only: the test file this result came from. */
  testFile?: string | null;
}
export interface Finding { file: string; quote: string; requirement: string | null; severity: "high" | "low"; problem: string; failure: string }

export type Role = "spec" | "plan" | "tests" | "build" | "repair" | "judge" | "review" | "change" | "edit";
export type StepErrorKind = "busy" | "quota" | "region" | "rate" | "input" | "blocked" | "network" | "aborted" | "server";
export class StepError extends Error {
  constructor(public kind: StepErrorKind, message: string) { super(message); this.name = "StepError" }
}
/** Typed payload per role. The server owns every prompt; the client can only send these fields. */
export interface StepPayloads {
  spec: { request: string; problems: string[] };
  plan: { spec: Spec; problems: string[] };
  /** only = write checks for these requirement ids; the others already have theirs */
  tests: { spec: Spec; plan: Plan; only?: string[]; problems: string[] };
  build: { spec: Spec; plan: Plan; write: string[]; existing: FileMap; problems: string[] };
  repair: { spec: Spec; plan: Plan; files: FileMap; tests: TestSuite; failures: CheckResult[]; findings: Finding[]; previousAttempt: string; problems: string[] };
  judge: { spec: Spec; plan: Plan; test: string; claim: string; problems: string[] };
  review: { spec: Spec; plan: Plan; files: FileMap; results: CheckResult[]; problems: string[] };
  /** the small edit spec for a finished program. known = its failing checks and open findings, since many changes ask to fix one */
  change: { request: string; spec: Spec; plan: Plan; files: FileMap; known: string[]; problems: string[] };
  /** spec and plan already describe the program after the change */
  edit: { request: string; summary: string; spec: Spec; plan: Plan; files: FileMap; write: string[]; restyle: boolean; known: string[]; problems: string[] };
}
export interface StepUsage { model: string; inputTokens: number; outputTokens: number; ms: number }
export interface StepResult { text: string; truncated: boolean; usage: StepUsage }
export interface StepOptions { signal?: AbortSignal; strong?: boolean; /** a model to skip for this call: the one whose last answer failed its gate */ avoid?: string; onText?: (soFar: string) => void; onModel?: (model: string) => void }
export type CallStep = <R extends Role>(role: R, payload: StepPayloads[R], opts?: StepOptions) => Promise<StepResult>;

/** Runs generated code in the isolated frame. Implementations never throw for a failing program. */
export interface Runner {
  /** kind-specific syntax, import and export checks that need a real parser. */
  inspect(kind: Kind, files: FileMap, plan: Plan): Promise<CheckResult[]>;
  unit(kind: Kind, files: FileMap, tests: FileMap): Promise<CheckResult[]>;
  /** web only: starts the app, captures errors, then runs each check in a fresh start. */
  ui(files: FileMap, checks: UiCheck[]): Promise<CheckResult[]>;
  cli(files: FileMap, checks: CliCheck[]): Promise<CheckResult[]>;
  /** srcdoc for the visitor's preview: loop guards and stand-ins included. */
  preview(files: FileMap): string;
  /** python run panel */
  run(files: FileMap, args: string[], stdin: string): Promise<{ stdout: string; stderr: string; exitCode: number; timedOut: boolean }>;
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
  /** Everything the visitor sent, attachment text included. Quotes are checked against this. */
  request: string;
  message: string; // what they typed, for display
  attachment: { name: string; chars: number } | null;
  stage: StageId;
  status: "running" | "asking" | "paused" | "stopped" | "done" | "failed";
  pauseReason: StepErrorKind | null;
  /** When an automatic retry will happen, for the countdown. */
  retryAt?: number | null;
  error: string | null;
  spec: Spec | null;
  plan: Plan | null;
  tests: TestSuite | null;
  testsHash: string | null;
  excluded: { id: string; why: "hollow" | "disputed"; reason: string }[];
  files: FileMap;
  results: CheckResult[];
  best: Snapshot | null;
  repairRounds: number;
  findings: Finding[];
  reviewed: boolean;
  /** Serious findings changed after the review and not reviewed again. */
  changedAfterReview?: Finding[];
  /** Findings dropped because their quote is not in the code. */
  unmatchedFindings?: number;
  endedEarly: "calls" | "build" | null;
  calls: (StepUsage & { role: Role })[];
  log: LogEntry[];
  output: FileMap | null; // the packaged folder
  /** Set when this run changes a finished version. request, message and attachment are then those of the change. */
  edit?: { number: number; summary: string; requirements: string[]; files: string[]; removed: string[]; restyle?: boolean } | null;
  /** What was asked before this run, oldest first, for display. */
  turns?: { message: string; attachment: { name: string; chars: number } | null }[];
  /** The version before this change, so it can be taken back. It holds no `previous` of its own. */
  previous?: RunState | null;
}
/** UI-only, never persisted. */
export interface Live { role: Role | null; model: string | null; text: string }

/* ---------- slice interfaces ---------- */

/** value is null when problems is non-empty, unless a partial value is still usable (tests). notes never block. */
export interface Gate<T> { value: T | null; problems: string[]; notes: string[] }
export interface ParsedFiles { files: FileMap; truncated: string[]; problems: string[] }
export interface Edit { path: string; search: string; replace: string }
export interface ParsedRepair { rootCause: string; files: FileMap; edits: Edit[]; disputes: { checkId: string; claim: string }[]; truncated: string[]; problems: string[] }
/** The edit spec, already merged. cannot = why nothing can be done, or "". */
export interface Change { cannot: string; spec: Spec; plan: Plan; summary: string; requirements: string[]; files: string[]; removed: string[] }
export interface Verdict { upheld: boolean; reason: string }
export type IntakeProblem = "empty" | "too-short" | "too-long" | "wrong-type" | "empty-file" | "not-text" | "too-many-files";

/** S1: src/lib/gates/index.ts exports these as plain functions. */
export interface Gates {
  readAttachment(files: { name: string; bytes: Uint8Array }[]): { ok: true; name: string; text: string } | { ok: false; problem: IntakeProblem; message: string };
  checkRequest(message: string, attachmentText: string | null, min?: number): { ok: true; request: string } | { ok: false; problem: IntakeProblem; message: string };
  checkSpec(raw: string, request: string): Gate<Spec>;
  checkPlan(raw: string, spec: Spec, maxFiles?: number): Gate<Plan>;
  checkTests(raw: string, spec: Spec, plan: Plan, only?: string[]): Gate<TestSuite>;
  checkChange(raw: string, request: string, spec: Spec, plan: Plan): Gate<Change>;
  /** the checks of requirements that did not change and still fit the plan */
  keepTests(tests: TestSuite, spec: Spec, plan: Plan, changed: string[]): TestSuite;
  mergeTests(kept: TestSuite, fresh: TestSuite): TestSuite;
  /** requirement ids with no non-excluded check */
  uncovered(spec: Spec, tests: TestSuite, excluded: { id: string }[]): string[];
  /** two stub sets: one whose functions throw, one whose functions return a sentinel */
  makeStubs(plan: Plan, kind: Kind): { throwing: FileMap; sentinel: FileMap };
  /** dependency order, at most 4 files each */
  batches(plan: Plan): string[][];
  parseFiles(raw: string, expected: string[]): ParsedFiles;
  /** per-file text and import checks after a build batch; keys are failing paths */
  checkCode(files: FileMap, written: string[], plan: Plan, kind: Kind): { problems: Record<string, string[]>; notes: string[] };
  /** static layer for web, also called by Runner.inspect */
  inspectWeb(files: FileMap, plan: Plan): CheckResult[];
  parseRepair(raw: string): ParsedRepair;
  applyRepair(files: FileMap, repair: ParsedRepair, plan: Plan): { files: FileMap; problems: string[] };
  parseVerdict(raw: string): Verdict | null;
  checkFindings(raw: string, files: FileMap, spec: Spec): Gate<Finding[]>;
}

/** start/resume reject with this when another tab is driving the same run. */
export class RunElsewhereError extends Error {
  constructor() { super("This build is running in another tab."); this.name = "RunElsewhereError"; }
}
export interface Store { save(s: RunState): Promise<void>; latest(): Promise<RunState | null>; remove(id: string): Promise<void> }
/** S4: src/lib/engine/index.ts exports createEngine(deps). S5 only talks to this. */
export interface Engine {
  start(message: string, attachment: { name: string; text: string } | null): Promise<void>;
  /** change the finished version; rejects with a message when the request is unusable */
  edit(message: string, attachment: { name: string; text: string } | null): Promise<void>;
  /** go back to the version before the current change */
  undo(state?: RunState): Promise<void>;
  /** question id to answer text; missing ids take the default */
  answer(answers: Record<string, string>): Promise<void>;
  stop(): void;
  /** continue a paused, stopped or reloaded run */
  resume(state?: RunState): Promise<void>;
  /** package the best snapshot of a stopped or paused run */
  finishNow(): Promise<void>;
  clear(): Promise<void>;
  state(): RunState | null;
  subscribe(fn: (s: RunState | null, live: Live) => void): () => void;
}
export interface EngineDeps { gates: Gates; call: CallStep; runner: Runner; store: Store; now?: () => number }
