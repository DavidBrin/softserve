import { z } from "zod";
import type { Role, StepPayloads } from "../lib/types";

/**
 * Structure is strict: a wrong shape is an `input` error. Free-form feedback (problems, failure details) is
 * clipped instead, because a long stack trace must not end a run.
 */
const text = (max: number) => z.string().max(max);
const clip = (max: number) => z.string().transform((s) => (s.length > max ? `${s.slice(0, max)} [cut]` : s));
const clipList = <T extends z.ZodType>(item: T, max: number) => z.array(item).transform((a) => a.slice(0, max));

const kind = z.enum(["web", "python"]);
const line = text(4_000);
const problems = clipList(clip(1_500), 40);
const path = text(200);
const fileMap = z.record(path, text(150_000)).refine((m) => Object.keys(m).length <= 40, "too many files");

const spec = z.object({
  title: line, slug: text(200), kind, summary: line,
  requirements: z.array(z.object({
    id: text(20), statement: line, given: line, when: line, then: line, quote: line.nullable(), assumption: line.nullable(),
  })).min(1).max(20),
  edgeCases: z.array(z.object({ input: line, expected: line })).max(40),
  nonGoals: z.array(line).max(40),
  questions: z.array(z.object({ id: text(100), question: line, why: line, options: z.array(line).max(20), defaultIndex: z.number() })).max(10),
  decisions: z.array(z.object({ question: line, answer: line, byUser: z.boolean() })).max(10),
  changes: z.array(z.object({ request: clip(500), summary: clip(4_000) })).max(20).optional(),
});

const plan = z.object({
  approach: line,
  decisions: z.array(z.object({ what: line, why: line, alternative: line })).max(20),
  visualDirection: line,
  files: z.array(z.object({
    path, purpose: line, pure: z.boolean(),
    exports: z.array(z.object({ name: text(200), kind: z.enum(["function", "class", "const"]), signature: line, behaviour: line })).max(60),
    imports: z.array(z.object({ from: path, names: z.array(text(200)).max(60) })).max(20),
    requirements: z.array(text(20)).max(20),
  })).min(1).max(20),
  ui: z.array(z.object({ id: text(200), role: text(500), purpose: line })).max(100),
});

const target = { target: text(200), css: text(500).optional(), nth: z.number().int().optional() };
const uiStep = z.discriminatedUnion("do", [
  z.object({ do: z.literal("click"), ...target }),
  z.object({ do: z.literal("type"), text: text(10_000), ...target }),
  z.object({ do: z.literal("select"), value: line, ...target }),
  z.object({ do: z.literal("press"), key: text(50), ...target }),
  z.object({ do: z.literal("expectText"), contains: line, ...target }),
  z.object({ do: z.literal("expectNoText"), contains: line, ...target }),
  z.object({ do: z.literal("expectValue"), equals: line, ...target }),
  z.object({ do: z.literal("expectVisible"), ...target }),
  z.object({ do: z.literal("expectHidden"), ...target }),
  z.object({ do: z.literal("expectCount"), target: text(200), css: text(500), count: z.number() }),
  z.object({ do: z.literal("reload") }),
  z.object({ do: z.literal("wait"), ms: z.number() }),
]);
const tests = z.object({
  files: fileMap,
  ui: z.array(z.object({ name: line, requirement: text(20), steps: z.array(uiStep).max(100) })).max(60),
  cli: z.array(z.object({
    name: line, requirement: text(20), files: fileMap,
    runs: z.array(z.object({
      args: z.array(line).max(60), stdin: text(100_000), stdoutContains: z.array(line).max(60), stdoutLacks: z.array(line).max(60).optional(), stderrContains: z.array(line).max(60),
      exitCode: z.number().nullable(),
    })).max(30),
  })).max(60),
});

const result = z.object({
  id: text(5_000), layer: z.enum(["static", "unit", "boot", "ui", "cli"]), name: text(5_000), requirement: text(20).nullable(),
  status: z.enum(["pass", "fail", "skipped"]), cause: z.enum(["assert", "throw", "load", "timeout"]).nullable(),
  detail: clip(3_000), file: path.nullable(),
});
const finding = z.object({
  file: path, quote: clip(2_000), requirement: text(20).nullable(), severity: z.enum(["high", "low"]), problem: clip(2_000), failure: clip(2_000),
});

const changeRequest = text(24_000).refine((s) => s.trim().length >= 3, "too short");

const PAYLOADS = {
  spec: z.object({ request: text(24_000).refine((s) => s.trim().length >= 12, "too short"), problems }),
  plan: z.object({ spec, problems }),
  tests: z.object({ spec, plan, only: z.array(text(20)).min(1).max(20).optional(), problems }),
  build: z.object({ spec, plan, write: z.array(path).min(1).max(8), existing: fileMap, problems })
    .refine((p) => p.write.every((w) => p.plan.files.some((f) => f.path === w)), "write lists a file that is not planned"),
  repair: z.object({
    spec, plan, files: fileMap, tests, failures: clipList(result, 30), findings: clipList(finding, 20), previousAttempt: clip(20_000), problems,
  }),
  judge: z.object({ spec, plan, test: text(100_000), claim: clip(4_000), problems }),
  review: z.object({ spec, plan, files: fileMap, results: clipList(result, 150), problems }),
  change: z.object({ request: changeRequest, spec, plan, files: fileMap, known: problems, problems }),
  edit: z.object({ request: changeRequest, summary: clip(4_000), spec, plan, files: fileMap, write: z.array(path).max(20), restyle: z.boolean(), known: problems, problems }),
} satisfies { [R in Role]: z.ZodType<StepPayloads[R]> };

const envelope = z.object({
  role: z.enum(Object.keys(PAYLOADS) as [Role, ...Role[]]),
  payload: z.unknown(),
  strong: z.boolean().default(false),
  skip: z.array(text(100)).max(20).default([]),
});

export type StepRequest = { [R in Role]: { role: R; payload: StepPayloads[R]; strong: boolean; skip: string[] } }[Role];

export function parseStep(body: unknown): { ok: true; step: StepRequest } | { ok: false; message: string } {
  const outer = envelope.safeParse(body);
  if (!outer.success) return { ok: false, message: describe(outer.error) };
  const inner = PAYLOADS[outer.data.role].safeParse(outer.data.payload);
  if (!inner.success) return { ok: false, message: describe(inner.error) };
  return { ok: true, step: { ...outer.data, payload: inner.data } as StepRequest };
}

function describe(error: z.ZodError): string {
  const issue = error.issues[0];
  return `Invalid ${issue?.path.join(".") || "request"}: ${issue?.message ?? "unknown problem"}`;
}
