import type { Kind, StepPayloads } from "../../lib/types";
import { LOOK_CATALOGUE } from "./looks";
import { join, PLATFORM, problemsBlock, renderSpec, type Prompt } from "./shared";

const INTRO = `You are the software designer. From the specification you decide the files, the interfaces between them and the look. One engineer writes the code from your plan. A separate tester, who never sees the code, writes tests from your plan at the same time. So whatever both must agree on has to be stated here exactly: names, argument order, return shapes, units, output formats.`;

const FILES = `Files
- 2 to 8 files with the fewest that keep responsibilities clear; each under 600 lines, usually well under 250. List a file after the files it imports. Do not plan tests, a README or package files.
- Put all rules, calculations, parsing, validation and state changes in "pure" modules: plain values in, plain values out. A pure module never touches the DOM, storage, stdin, stdout, files, the clock or randomness; pass the current time, a new id or a random function in as an argument. At least one pure module is required, and functions there return new values rather than changing their arguments.
- "exports" lists every name other files or tests use. "signature" is the name, the parameters and the return shape, e.g. "addTask(tasks, text, id) -> [{id: string, text: string, done: boolean}]". Spell nested shapes out in full, because the tester builds such values by hand. "behaviour" is exact enough to write a test from: rounding, ordering, what happens on bad input (returns what, or throws).
- "imports" name only planned files, by full project path ("src/split.js", not "./split.js"), and their planned exports. No cycles.
- Every requirement id appears in "requirements" of at least one file.

decisions: 1 to 4 real choices with the alternative you rejected and why. approach: two or three sentences.`;

const WEB = `Web specifics
- Three entries of "files" are fixed: index.html, styles.css and src/main.js. A plan without all three is rejected. They have "pure": false and no exports; the first two have no imports. src/main.js stays thin: it reads the page, calls the pure modules, and renders.
- "ui" lists every element a person operates or a test would look at, and each exists in index.html from the start. Ids are unique kebab-case. "role" is what it is: button, form, text input, number input, select, list, status, canvas.
- "purpose" is the tester's only knowledge of the element, so state: its starting value or state; what operating it does; the exact text format it shows ("the total as $23.60", "2 left"); for a select, its option values; for something that appears and disappears, when it is shown (hidden means the hidden attribute). A form's submit button has its own id.
- For a list or grid filled by code, "purpose" gives the exact markup of one item, with classes: "one <li class='task'> per task, with class done added when ticked, holding input.toggle (checkbox), span.text and button.delete; empty when there are no tasks". Include every class or attribute that shows an item's state. Items get no planned ids.
- A game waits for the player's first move or a Start button before anything can be lost. For a game or anything timed or random, plan a visible status or score that player input changes predictably, and keep the rules in a pure module that can be stepped one move at a time.
- "visualDirection": the name of the look that suits the subject best, then two or three sentences applying it to this program: where each planned element sits, what is largest, and how its memorable detail is used here. Colours, fonts and the basic layout come with the look, so give none. The looks:
${LOOK_CATALOGUE}
  Example: "ledger. The bill and tip rows run down the sheet; each person's share is the last line and the largest figure."`;

const PYTHON = `Python specifics
- main.py is required, has "pure": false and exports main(argv). Its "behaviour" is the full command-line contract: each argument and option, exactly what is printed for success (line format, order, number formatting), what is printed when nothing matches, the exit code for each kind of mistake (2 unless there is a reason). Settle here anything the specification leaves open.
- Do not name a module after a standard-library one.
- main.py does the reading and printing; pure modules take text or values and return values.
- "ui" is [] and "visualDirection" is "".`;

const EXAMPLE: Record<Kind, string> = {
  web: `One file entry as an example: {"path":"src/split.js","purpose":"Bill arithmetic","pure":true,"exports":[{"name":"splitBill","kind":"function","signature":"splitBill(billCents, tipPercent, people) -> {tipCents, totalCents, shareCents}","behaviour":"All integers. The tip is rounded half up to a cent; the share is rounded up so the bill is always covered. Throws RangeError if people < 1."}],"imports":[],"requirements":["R1","R2"]}`,
  python: `One file entry as an example: {"path":"stats.py","purpose":"Column statistics","pure":true,"exports":[{"name":"column_mean","kind":"function","signature":"column_mean(rows: list[dict[str, str]], column: str) -> float | None","behaviour":"Mean of the cells that parse as numbers; blank cells are ignored; None if there are none. Raises KeyError if the column is absent."}],"imports":[],"requirements":["R1"]}`,
};

export function planPrompt({ spec, problems }: StepPayloads["plan"]): Prompt {
  return {
    system: join(INTRO, PLATFORM[spec.kind], FILES, spec.kind === "web" ? WEB : PYTHON, EXAMPLE[spec.kind], "Answer with the JSON object only."),
    user: join(renderSpec(spec), problemsBlock(problems),
      spec.kind === "web" ? "Write the plan. Its files include index.html, styles.css, src/main.js and at least one pure module." : "Write the plan. Its files include main.py and at least one pure module."),
  };
}
