import type { FileMap, Kind, Plan, PlannedFile, Spec } from "../../lib/types";

export interface Prompt { system: string; user: string }

/** Wraps data in a tag the data itself cannot close. */
export function block(tag: string, text: string): string {
  return `<${tag}>\n${text.replaceAll(`</${tag}`, `<\\/${tag}`).trimEnd()}\n</${tag}>`;
}

export function join(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join("\n\n");
}

const bullets = (items: string[]) => items.map((i) => `- ${i}`).join("\n");

export function problemsBlock(problems: string[]): string {
  if (!problems.length) return "";
  return `Your previous answer was rejected by an automatic check. Fix every problem below, keep what was right, and send the complete answer again.\n${block("problems", bullets(problems))}`;
}

export function renderSpec(spec: Spec): string {
  return block("spec", join(
    `${spec.title} (${spec.kind})\n${spec.summary}`,
    `Requirements\n${spec.requirements.map((r) =>
      `${r.id}. ${r.statement}\n   Given ${r.given}\n   When ${r.when}\n   Then ${r.then}${r.assumption ? `\n   (assumed: ${r.assumption})` : ""}`).join("\n")}`,
    spec.edgeCases.length > 0 && `Edge cases\n${bullets(spec.edgeCases.map((e) => `${e.input} -> ${e.expected}`))}`,
    spec.nonGoals.length > 0 && `Not to be built\n${bullets(spec.nonGoals)}`,
    spec.decisions.length > 0 && `Settled questions (these win over the wording of any requirement)\n${bullets(spec.decisions.map((d) => `${d.question} ${d.answer}`))}`,
    !!spec.changes?.length && `Changes made since the first version, oldest first (a later one wins over anything above that it contradicts)\n${bullets(spec.changes.map((c) => c.summary))}`,
  ));
}

function renderFile(f: PlannedFile): string {
  return [
    `${f.path}${f.pure ? " [pure]" : ""}: ${f.purpose}${f.requirements.length ? ` (${f.requirements.join(", ")})` : ""}`,
    ...f.imports.map((i) => `  imports ${i.names.join(", ")} from ${i.from}`),
    ...f.exports.map((e) => `  exports ${e.kind} ${e.signature.includes(e.name) ? e.signature : `${e.name}: ${e.signature}`}\n    ${e.behaviour}`),
  ].join("\n");
}

export function renderPlan(plan: Plan): string {
  return block("plan", join(
    plan.approach,
    plan.decisions.length > 0 && `Decisions\n${bullets(plan.decisions.map((d) => `${d.what}: ${d.why}`))}`,
    plan.visualDirection && `Visual direction\n${plan.visualDirection}`,
    `Files\n${plan.files.map(renderFile).join("\n")}`,
    plan.ui.length > 0 && `Page elements (DOM id, role, purpose)\n${plan.ui.map((u) => `#${u.id} (${u.role}): ${u.purpose}`).join("\n")}`,
  ));
}

export function renderFiles(files: FileMap): string {
  return Object.entries(files).map(([path, text]) => `=== FILE: ${path} ===\n${text.trimEnd()}\n=== END FILE ===`).join("\n");
}

/** What generated code can and cannot do where it runs. Planner, builder and fixer all need it. */
export const PLATFORM: Record<Kind, string> = {
  web: `The program is a static page: index.html, styles.css and ES modules under src/, opened as is. It is previewed in a locked-down frame:
- No network and no packages. No CDN, web font, remote image, fetch or XMLHttpRequest. Draw icons with inline SVG or text, use system font stacks, and keep data in a JS module, not a JSON file.
- index.html loads one script, <script type="module" src="src/main.js"></script>, and one stylesheet, <link rel="stylesheet" href="styles.css">. No inline scripts or on... attributes.
- Every form handler calls preventDefault. Popups, new windows and file downloads are blocked, so anything exported is also shown on the page as text to copy.
- Storage can throw. Every localStorage read, parse and write sits in try/catch and the page still works without it.
- A loop that runs for 2 seconds without yielding is stopped. Animate with requestAnimationFrame or timers.`,
  python: `The program is standard-library Python run from the command line. It must work on Python 3.10, and is tested in a browser build of a newer one:
- No packages, network, threads, subprocesses, curses, tkinter or signals.
- main.py defines main(argv), where argv excludes the program name. It returns an exit code (0 for success), prints results to stdout and errors to stderr, and ends with:
  if __name__ == "__main__":
      sys.exit(main(sys.argv[1:]))
- All modules sit beside main.py. input() raises EOFError when stdin runs out, so handle that. A user mistake (missing file, bad argument, malformed data) gives a one-line message and exit code 2 (what argparse uses), never a traceback.`,
};
