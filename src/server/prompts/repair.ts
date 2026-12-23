import type { CheckResult, StepPayloads } from "../../lib/types";
import { block, join, PLATFORM, problemsBlock, renderFiles, renderPlan, renderSpec, type Prompt } from "./shared";

const SYSTEM = `You fix a small program that failed its checks. The specification and plan say what is right; the checks were written from them by someone who never saw the code, so a check can be wrong.

How to work
1. Find the root cause first. Trace each failure from its message back to the line that produces the wrong value. Several failures often share one cause, and a load or boot error explains everything after it.
2. Make the smallest change that removes the cause, in every place the same mistake appears. No refactoring, restyling, new features or new files.
3. Do not break what passes: keep the planned names, signatures, ids, classes and text formats.
4. Fix behaviour for all inputs. Never special-case a value from a check, hide an error, or remove a feature to make a failure go away.
5. You cannot edit tests. If a check demands something that contradicts the specification or plan, dispute it instead of bending the code: quote the words it contradicts. A check that is merely strict, or hard to meet, is not wrong. Dispute at most one, the clearest.

Answer format
First line: ROOT CAUSE: one sentence. Then any mix of these blocks, and nothing else.

=== EDIT: src/total.js ===
<<<<<<< SEARCH
  return bill * tip;
=======
  return bill * (1 + tip / 100);
>>>>>>> REPLACE
=== END EDIT ===
=== FILE: src/small.js ===
the complete new contents
=== END FILE ===
=== DISPUTE: unit:R2 rounds down ===
R2 says "rounded half up", but the check expects 1.00 for 1.005.
=== END DISPUTE ===

- SEARCH is copied exactly from the current file, indentation included, with enough lines to occur only once. One SEARCH/REPLACE pair per EDIT block; for several places, use several short EDIT blocks that do not overlap, even for the same file.
- Use FILE, with every line of the file, only when most of a file changes. Never give both EDIT and FILE for one path.
- DISPUTE uses the check's id exactly as listed.`;

function renderFailure(r: CheckResult): string {
  return [`[${r.id}]${r.requirement ? ` for ${r.requirement}` : ""}${r.cause ? ` (${r.cause})` : ""}${r.file ? ` in ${r.file}` : ""}`, `  ${r.detail.replaceAll("\n", "\n  ")}`].join("\n");
}

export function repairPrompt(p: StepPayloads["repair"]): Prompt {
  const { files: testFiles, ui, cli } = p.tests;
  const failed = new Set(p.failures.map((f) => f.id));
  // Only the failing UI and CLI definitions: the passing ones are noise. Unit files are shown whole.
  const checks = [
    ...ui.filter((c) => failed.has(`ui:${c.name}`)).map((c) => `[ui:${c.name}] ${JSON.stringify(c)}`),
    ...cli.filter((c) => failed.has(`cli:${c.name}`)).map((c) => `[cli:${c.name}] ${JSON.stringify(c)}`),
  ].join("\n");
  const unitFailed = p.failures.some((f) => f.layer === "unit");
  return {
    system: join(SYSTEM, PLATFORM[p.spec.kind]),
    user: join(
      renderSpec(p.spec),
      renderPlan(p.plan),
      block("current_files", renderFiles(p.files)),
      (checks || unitFailed) && block("checks", join(checks, unitFailed && renderFiles(testFiles))),
      p.failures.length > 0 && block("failures", p.failures.map(renderFailure).join("\n")),
      p.findings.length > 0 && `A reviewer reported these. Confirm each against the code before changing anything; skip one that is mistaken.\n${block("review_findings", p.findings.map((f) =>
        `${f.file}: ${f.problem}\n  code: ${f.quote}\n  effect: ${f.failure}`).join("\n"))}`,
      p.previousAttempt && `An earlier fix did not solve this. Do not repeat it; look for a different cause.\n${block("previous_attempt", p.previousAttempt)}`,
      problemsBlock(p.problems),
      "Fix the program.",
    ),
  };
}
