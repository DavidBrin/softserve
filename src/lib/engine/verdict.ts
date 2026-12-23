import type { CheckResult, RunState } from "../types";

export interface Outcome {
  headline: string;
  passed: number;
  total: number;
  requirements: { id: string; statement: string; status: "passed" | "failed" | "not checked" }[];
}

/** Requirement ids named by the tests in a file, for when the file never loaded and so reported none itself. */
function namedIn(source: string): Set<string> {
  return new Set([...source.matchAll(/["'`](R\d+)\b|\bdef test_(R\d+)(?=[_(])/g)].map((m) => (m[1] ?? m[2])!));
}

/** A file that did not load is its own result, `unit:<path>`. */
const testFileOf = (r: CheckResult) => r.testFile ?? r.id.replace(/^unit:/, "");

/** The result being delivered: always the best snapshot, never a later attempt that is still unproven. */
export function deliveredResults(s: RunState): CheckResult[] {
  if (s.status === "failed") return [];
  const excluded = new Set(s.excluded.map((e) => e.id));
  return (s.best ? s.best.results : s.results).filter((r) => !excluded.has(r.id));
}

export function verdict(s: RunState): Outcome {
  const results = deliveredResults(s);
  const touches = (r: CheckResult, id: string) => {
    if (r.requirement) return r.requirement === id;
    if (r.layer !== "unit" || r.status === "pass") return false;
    return namedIn(s.tests?.files[testFileOf(r)] ?? "").has(id); // r.file is the source at fault, not the test
  };
  const requirements = (s.spec?.requirements ?? []).map(({ id, statement }) => {
    const mine = results.filter((r) => touches(r, id));
    const status = mine.some((r) => r.status === "fail") ? "failed" as const
      : mine.length > 0 && mine.every((r) => r.status === "pass") ? "passed" as const : "not checked" as const;
    return { id, statement, status };
  });
  const total = requirements.length;
  const passed = requirements.filter((r) => r.status === "passed").length;
  return { headline: headline(s, results, passed, total), passed, total, requirements };
}

function headline(s: RunState, results: CheckResult[], passed: number, total: number): string {
  if (s.status === "failed") return "This build failed, so nothing was checked.";
  if (!total) return "There is no spec yet.";
  if (!results.length) return "No checks were run on this version.";
  const base = `${passed} of ${total} requirements passed their checks`;
  if (results.some((r) => r.layer === "static" && r.status === "fail")) return `${base}, and the code has errors that stop it from loading or fitting together.`;
  if (results.some((r) => r.layer === "boot" && r.status === "fail")) return `${base}, and the page did not start cleanly.`;
  return `${base}.`;
}
