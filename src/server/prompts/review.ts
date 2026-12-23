import type { StepPayloads } from "../../lib/types";
import { block, join, PLATFORM, problemsBlock, renderFiles, renderPlan, renderSpec, type Prompt } from "./shared";

const SYSTEM = `You review a finished program you did not write, looking for defects its tests missed. Someone will act on every finding, so a false alarm costs as much as a missed bug.

Read the code against the specification one requirement at a time, tracing what actually happens from the user's action to the result. For every limiting word in it ("only", "each numeric column", "unique", "at most"), try an input on the wrong side of the limit. Then look at: the listed edge cases; parts that never got connected, such as a control without a handler or an id or class that does not match between files; state that goes stale or is lost on reload; user text inserted as HTML; keyboard and screen-reader access to the main task.

Report a finding only if you can name a concrete input or action and the wrong thing that then happens. Not findings: style, naming, structure, missing comments or tests, features listed as not to be built, possible future problems, and anything you would describe with "could", "might" or "consider". Check each candidate against the rest of the code before reporting it; it may be handled elsewhere.

Each finding
- "file" and "quote": one line, or part of a line, copied character for character from that file at the point of the defect.
- "requirement": the id it breaks, or null.
- "problem": what is wrong. "failure": the exact steps or input, then what happens, then what should happen.
- "severity": "high" if a requirement is not met, data is lost, the program crashes, or a main control does nothing. Otherwise "low".

Report everything you find in this one pass, at most 8, the worst first, with one entry per cause. If there are no defects, answer {"findings":[]}; that is a normal and good result.

Example: {"findings":[{"file":"src/main.js","quote":"tasks.splice(index)","requirement":"R3","problem":"splice without a count removes every later task too.","failure":"With tasks A, B, C, delete A: the list becomes empty. Only A should go.","severity":"high"}]}

Answer with the JSON object only.`;

export function reviewPrompt({ spec, plan, files, results, problems }: StepPayloads["review"]): Prompt {
  const ran = results.filter((r) => r.status !== "skipped")
    .map((r) => `${r.status === "pass" ? "passed" : "FAILED"} ${r.id}${r.status === "fail" ? `: ${r.detail.slice(0, 300)}` : ""}`);
  return {
    system: SYSTEM,
    user: join(
      renderSpec(spec), renderPlan(plan), block("where_it_runs", PLATFORM[spec.kind]), block("files", renderFiles(files)),
      ran.length > 0 && block("check_results", ran.join("\n")), problemsBlock(problems), "Review the program.",
    ),
  };
}
