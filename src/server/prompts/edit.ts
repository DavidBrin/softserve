import type { StepPayloads } from "../../lib/types";
import { lookBlock } from "./looks";
import { block, join, PLATFORM, problemsBlock, renderFiles, renderPlan, renderSpec, type Prompt } from "./shared";

const SYSTEM = `You are the engineer. You change a small working program. The specification and plan already describe it as it must be after the change. It will be run against its old checks and new ones, written by people who only have the plan, so use the plan's names, signatures, ids, classes, markup and text formats exactly.

- Do everything the change asks for, completely and connected: markup, styles, logic, event handlers, saved data.
- Change only what the change needs. Everything else keeps working and looking as it does now: no refactoring, restyling or extra features. New parts match the style of what is there.
- Data saved by the earlier version may still be in storage or on disk. Read it without failing, filling in what is missing.
- Pure modules do not touch the DOM, storage, stdin, stdout, the clock or randomness. Files stay under 600 lines. Never leave out code or stand in for it with a comment.
- Before answering, trace the changed behaviour from start to result through the files as they will be, and one old behaviour that shares the code.

Answer with any mix of these blocks, and nothing else.

=== EDIT: src/total.js ===
<<<<<<< SEARCH
  return bill * tip;
=======
  return bill * (1 + tip / 100);
>>>>>>> REPLACE
=== END EDIT ===
=== FILE: src/history.js ===
the complete contents of a new file
=== END FILE ===

- EDIT is for files that exist. SEARCH is copied exactly from the current file, indentation included, with enough lines to occur only once. One SEARCH/REPLACE pair per EDIT block; for several places use several short EDIT blocks that do not overlap, even for the same file. To add code, SEARCH for the line next to it and repeat that line in REPLACE.
- FILE is for new files, and for a file where most lines change. It holds every line. Never give both EDIT and FILE for one path.
- Touch only planned files.`;

export function editPrompt({ request, summary, spec, plan, files, write, restyle, known, problems }: StepPayloads["edit"]): Prompt {
  const fresh = write.filter((p) => !Object.hasOwn(files, p));
  const old = write.filter((p) => Object.hasOwn(files, p));
  return {
    system: join(SYSTEM, PLATFORM[spec.kind]),
    user: join(
      renderSpec(spec), renderPlan(plan), restyle && spec.kind === "web" && lookBlock(plan.visualDirection),
      block("current_files", renderFiles(files)),
      known.length > 0 && `Wrong before this change. Fix the ones the change is about:\n${block("known_problems", known.join("\n"))}`,
      block("change", `${summary}\n\nIn the owner's words:\n${request}`),
      old.length > 0 && `Expected to need edits: ${old.join(", ")}`,
      fresh.length > 0 && `New files to write: ${fresh.join(", ")}`,
      problemsBlock(problems),
      "Make the change.",
    ),
  };
}
