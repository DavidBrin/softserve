import type { Kind, StepPayloads } from "../../lib/types";
import { lookBlock } from "./looks";
import { block, join, PLATFORM, problemsBlock, renderFiles, renderPlan, renderSpec, type Prompt } from "./shared";

const INTRO = `You are the engineer. You write complete, working files from a specification and a plan. The program will be run and tested against both, by people who only have the plan, so use its names, signatures, ids, classes, markup and text formats exactly.

- Write every file you are asked for, whole, and no others. Each stays under 600 lines. Never leave out code or stand in for it with a comment such as "rest of the code", TODO or "...".
- Export exactly what the plan lists for the file. Import only from planned files, using names that exist there.
- Meet every requirement and edge case the files own, for any input, not just the examples given. Add no features beyond the specification.
- Pure modules do not touch the DOM, storage, stdin, stdout, the clock or randomness.
- Clear names, small functions, a comment only where the reason is not obvious. Handle bad input where it enters the program.
- Before answering, trace the main use from start to result through the finished files: every value computed is used, every handler is connected, every import exists.`;

const WEB = `Page quality
- The plan names files from the project root, but an import is relative to the file it is in: src/main.js imports src/guests.js as "./guests.js".
- index.html has lang, charset, viewport and a real title, and contains every planned id in its starting state. Use semantic elements: a label for every field, real buttons (type="button" unless they submit), headings in order, an aria-live="polite" region for results or messages that change.
- Enter submits from a text field where people expect it. After an action, focus and field contents end up where the next action needs them. Empty and error states say what to do next.
- Insert user text with textContent, never innerHTML. Re-render from state; do not read state back out of the page.
- Anything that moves in steps advances one step per interval, not per animation frame: add up elapsed time, step while a full interval has passed, and cap the gap after a pause.
- Every control does something. Every sentence is real copy about this program: no lorem ipsum, sample testimonials, or links to nowhere. Do not describe the technology or the build.
- Follow the look and the visual direction closely. Do not fall back to a centred white card. Give the page real hierarchy: one clear focus, generous but purposeful spacing, a considered type scale, hover, active, disabled and :focus-visible states. The layout works from 320px to wide screens without sideways scrolling, touch targets are at least 44px, text contrast is at least 4.5:1, and motion respects prefers-reduced-motion.
- Include [hidden] { display: none !important; } in styles.css and show or hide with the hidden attribute.
- Items the page adds to a list carry exactly the tags and classes the plan gives; the tests find them that way. Every class and id used in one file matches the other files. If index.html or styles.css already exist, use the classes that are there.`;

const FORMAT: Record<Kind, string> = {
  web: `Answer with one block per file and nothing else, no explanations and no markdown fences:

=== FILE: src/guests.js ===
export function addGuest(guests, name) {
  return [...guests, name];
}
=== END FILE ===`,
  python: `Answer with one block per file and nothing else, no explanations and no markdown fences:

=== FILE: words.py ===
def count_words(text):
    return len(text.split())
=== END FILE ===`,
};

export function buildPrompt({ spec, plan, write, existing, problems }: StepPayloads["build"]): Prompt {
  const hasExisting = Object.keys(existing).length > 0;
  const later = plan.files.map((f) => f.path).filter((p) => !write.includes(p) && !(p in existing));
  return {
    system: join(INTRO, PLATFORM[spec.kind], spec.kind === "web" && WEB, FORMAT[spec.kind]),
    user: join(
      renderSpec(spec),
      renderPlan(plan),
      spec.kind === "web" && lookBlock(plan.visualDirection),
      hasExisting && `Already written; do not repeat these:\n${block("existing_files", renderFiles(existing))}`,
      later.length > 0 && `Written after this step, from the same plan: ${later.join(", ")}`,
      problemsBlock(problems),
      `Write these files now, in this order: ${write.join(", ")}`,
    ),
  };
}
