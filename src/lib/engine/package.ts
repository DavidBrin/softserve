import type { CheckResult, FileMap, Finding, RunState } from "../types";
import type { EngineState } from "./state";
import { deliveredResults, verdict } from "./verdict";

/** Model and visitor text, made safe to sit inside a markdown line. */
const line = (s: string) => s.replace(/\s+/g, " ").trim().replace(/\\/g, "\\\\").replace(/[<*]/g, "\\$&").replace(/__/g, "\\_\\_");
const cell = (s: string) => line(s).replace(/\|/g, "\\|") || "-";
const row = (cells: string[]) => `| ${cells.join(" | ")} |`;
const table = (head: string[], rows: string[][], paths = false) =>
  [row(head), `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => row(r.map((c, i) => (paths && i === 0 ? code(c) : cell(c)))))].join("\n");
const list = (items: string[], none: string) => (items.length ? items.map((i) => `- ${line(i)}`).join("\n") : none);
const code = (s: string) => `\`${s.replace(/`/g, "'").replace(/\s+/g, " ")}\``;
const doc = (parts: (string | false | null | undefined)[]) => `${parts.filter(Boolean).join("\n\n")}\n`;

/** The folder the visitor downloads, built only from what the run recorded. */
export function packageRun(s: RunState, singleFileHtml: string | null): FileMap {
  const source = s.best?.files ?? s.files;
  const tests = s.tests?.files ?? {};
  const web = s.spec?.kind !== "python";
  const out: FileMap = { ...source, ...tests };
  if (web) {
    out["package.json"] = `${JSON.stringify({ name: s.spec?.slug || "software", version: "1.0.0", private: true, type: "module", scripts: { test: "node --test" } }, null, 2)}\n`;
    if (singleFileHtml !== null) out["open-me.html"] = singleFileHtml;
  } else {
    out["tests/__init__.py"] = "";
  }
  out["README.md"] = readme(s, Object.keys(source), Object.keys(tests), web, singleFileHtml !== null);
  out["SPEC.md"] = specDoc(s);
  out["REPORT.md"] = report(s);
  return out;
}

function readme(s: RunState, source: string[], tests: string[], web: boolean, single: boolean): string {
  // Disputed tests are left out of the results but are still in the folder.
  const failing = deliveredResults(s).filter((r) => r.layer === "unit" && r.status === "fail").length
    + s.excluded.filter((e) => e.why === "disputed" && e.id.startsWith("unit:")).length;
  const purpose = new Map(s.plan?.files.map((f) => [f.path, f.purpose]));
  const extras: [string, string][] = [
    ...(web && single ? [["open-me.html", "The whole page in one file, for opening by double-click"] as [string, string]] : []),
    ...(web ? [["package.json", "Marks the code as modules and holds the test command"] as [string, string]] : []),
    ...tests.map((p) => [p, "Unit tests"] as [string, string]),
    ...(web ? [] : [["tests/__init__.py", "Lets Python find the tests"] as [string, string]]),
    ["SPEC.md", "What this was meant to do"],
    ["REPORT.md", "What was checked, what passed and what did not"],
  ];
  const serve = "Browsers block modules opened from disk, so serve the folder and open the address it prints:\n\n```\nnpx serve .\n```\n\nor `python3 -m http.server 8000`, then http://localhost:8000.";
  const run = !web ? "You need Python 3.10 or newer. In this folder:\n\n```\npython3 main.py\n```\n\nNothing else has to be installed."
    : single ? `Double-click \`open-me.html\`.\n\nTo work on the source instead, use \`index.html\`. ${serve}` : `Open \`index.html\` through a local server. ${serve}`;
  const test = !tests.length ? "This folder has no unit tests."
    : web ? "You need Node 20 or later. In this folder:\n\n```\nnode --test\n```" : "In this folder:\n\n```\npython3 -m unittest\n```";
  return doc([
    `# ${line(s.spec?.title || "Software")}`,
    s.spec && line(s.spec.summary),
    `**${verdict(s).headline}** See REPORT.md for the details.`,
    web ? "## Open it" : "## Run it", run,
    "## Run the tests", test,
    tests.length > 0 && failing > 0 && `${failing} of these tests ${failing === 1 ? "is" : "are"} expected to fail; REPORT.md says why.`,
    "## Files", table(["File", "What it is"], [...source.filter((p) => !(web && p === "package.json")).map((p) => [p, purpose.get(p) ?? "Source"]), ...extras], true),
    "## Who wrote this", "This software, its tests and its spec were written by AI (softserve, using Google Gemini models). No person has reviewed it. Try it yourself before you rely on it.",
  ]);
}

function specDoc(s: RunState): string {
  const spec = s.spec;
  if (!spec) return doc(["# Spec", "No spec was written."]);
  return doc([
    `# Spec: ${line(spec.title)}`,
    line(spec.summary),
    `Kind: ${spec.kind === "web" ? "web page" : "Python command-line program"}`,
    !!spec.changes?.length && "## Changes since the first version",
    !!spec.changes?.length && list(spec.changes.map((c) => c.summary), ""),
    "## Requirements",
    table(["Id", "Requirement", "Given", "When", "Then", "Comes from"], spec.requirements.map((r) =>
      [r.id, r.statement, r.given, r.when, r.then, r.quote !== null ? `Your words: "${r.quote}"` : `Assumption: ${r.assumption ?? "not stated"}`])),
    "## Questions and answers",
    spec.decisions.length ? table(["Question", "Answer", "Chosen by"], spec.decisions.map((d) => [d.question, d.answer, d.byUser ? "you" : "default"])) : "No questions were asked.",
    "## Edge cases",
    spec.edgeCases.length ? table(["Input", "Expected"], spec.edgeCases.map((e) => [e.input, e.expected])) : "None listed.",
    "## Not included",
    list(spec.nonGoals, "Nothing was ruled out."),
    s.plan && "## Plan",
    s.plan && line(s.plan.approach),
    s.plan && table(["File", "Purpose", "Requirements"], s.plan.files.map((f) => [f.path, f.purpose, f.requirements.join(", ")]), true),
  ]);
}

const STATUS: Record<CheckResult["status"], string> = { pass: "passed", fail: "failed", skipped: "did not run" };
const LAYER: Record<CheckResult["layer"], string> = { static: "code check", boot: "start", unit: "unit test", ui: "page check", cli: "command-line check" };

function report(s: RunState): string {
  const outcome = verdict(s);
  const results = deliveredResults(s);
  const progress = (s as Partial<EngineState>).progress;
  const changed = s.changedAfterReview ?? [];
  const unmatched = s.unmatchedFindings ?? 0;
  const spec = s.spec;
  const assumptions = spec?.requirements.flatMap((r) => (r.assumption ? [`${r.id}: ${r.assumption}`] : [])) ?? [];
  const testNotes = s.log.filter((l) => l.stage === "tests" && l.kind === "note").map((l) => l.text);
  const models = new Map<string, number>();
  for (const c of s.calls) models.set(c.model, (models.get(c.model) ?? 0) + 1);

  return doc([
    `# Report: ${line(spec?.title ?? "unfinished run")}`,
    `**${outcome.headline}**`,
    "The checks were written by the same AI that wrote the code, so try it yourself too.",
    s.edit && "## This change",
    s.edit && line(s.edit.summary),
    s.edit && (s.edit.requirements.length ? `New or changed requirements: ${s.edit.requirements.join(", ")}. Checks of the other requirements were kept from the version before and run again.`
      : "It changed no requirement, so it has no check of its own. The checks of the version before were run again."),
    s.endedEarly === "calls" && "The run stopped at its limit of model calls. This is the best version it had.",
    s.endedEarly === "build" && "Some files were not finished properly within the allowed attempts when the code was first written.",
    progress?.cutOff && `The process stopped before its end: ${line(progress.cutOff)} This is the best version it had.`,
    progress?.packagedEarly && "This folder was packaged before the process had finished.",
    "## Requirements",
    outcome.requirements.length ? table(["Id", "Requirement", "Result"], outcome.requirements.map((r) => [r.id, r.statement, r.status])) : "None recorded.",
    "## Checks",
    results.length ? table(["Check", "Kind", "Requirement", "Result", "Detail"], results.map((r) => [r.name, LAYER[r.layer], r.requirement ?? "", STATUS[r.status], r.detail])) : "No checks were run on this version.",
    "## Tests that do not count",
    s.excluded.length ? table(["Test", "Why", "Reason"], s.excluded.map((e) => [e.id, e.why === "hollow" ? "proves nothing" : "contradicts the spec", e.reason])) : progress?.redCheckMissed ? "None were identified." : "None.",
    progress?.redCheckMissed && "Some or all of the tests could not be tried against an empty program, so there may be tests here that prove nothing.",
    testNotes.length > 0 && "## Notes on the tests",
    testNotes.length > 0 && list(testNotes, ""),
    "## Edge cases",
    spec?.edgeCases.length ? `The tests were asked to cover these. Which of them a test really exercises was not recorded.\n\n${table(["Input", "Expected"], spec.edgeCases.map((e) => [e.input, e.expected]))}` : "None listed.",
    "## Review",
    s.reviewed ? "A separate model call read the finished code once." : "The code was not reviewed.",
    s.reviewed && (s.findings.length ? `Open findings:\n\n${findings(s.findings)}` : changed.length ? "No other findings are open." : !unmatched && "It reported no findings."),
    s.reviewed && unmatched > 0 && `${unmatched} ${unmatched === 1 ? "finding was" : "findings were"} dropped, because the code quoted is not in the files. This is not a clean review.`,
    changed.length > 0 && `Changed after the review. The checks ran again, but the code was not reviewed a second time:\n\n${findings(changed)}`,
    "## Design decisions",
    s.plan?.decisions.length ? table(["Decision", "Why", "Alternative"], s.plan.decisions.map((d) => [d.what, d.why, d.alternative])) : "None recorded.",
    "## Questions and answers",
    spec?.decisions.length ? table(["Question", "Answer", "Chosen by"], spec.decisions.map((d) => [d.question, d.answer, d.byUser ? "you" : "default"])) : "No questions were asked.",
    "## Assumptions", list(assumptions, "None."),
    "## Not included", list(spec?.nonGoals ?? [], "Nothing was ruled out."),
    "## How it was made",
    `${s.edit ? "For this change: " : ""}${s.calls.length} model calls, ${s.repairRounds} repair ${s.repairRounds === 1 ? "round" : "rounds"}.`,
    models.size > 0 && table(["Model", "Calls"], [...models].map(([m, n]) => [m, String(n)])),
  ]);
}

function findings(items: Finding[]): string {
  return items.map((f) => `- **${f.severity === "high" ? "Serious" : "Minor"}**, ${code(f.file)}${f.requirement ? `, ${f.requirement}` : ""}: ${line(f.problem)} ${line(f.failure)}\n  Code: ${code(f.quote)}`).join("\n");
}
