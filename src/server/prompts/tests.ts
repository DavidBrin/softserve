import type { Kind, StepPayloads } from "../../lib/types";
import { join, problemsBlock, renderPlan, renderSpec, type Prompt } from "./shared";

const INTRO = `You are the tester. The code does not exist yet; you write the checks it must pass, from the specification and the plan alone. A wrong check does real harm, because the engineer will then break correct code to satisfy it.

What to check
- Every requirement gets at least one check, through the layer that shows it best: unit tests for rules and calculations, {surface} for what a user sees. Then check each edge case the specification lists, under the id of the requirement it belongs to. About 6 to 16 checks in all; skip near-duplicates.
- Take each expected value from the specification or plan, or work it out by hand step by step before writing it. If neither document settles a result, do not assert it.
- Test what each requirement rules out, not only what it asks for. Every limiting word ("only", "each numeric column", "unique", "at most", "today") needs a case on the wrong side of the limit, showing it is left out or refused: for "each numeric column", a text column that must not appear.
- Check behaviour, not wording. Assert text only where the specification or plan fixes that text; otherwise assert the number, name or value the user entered that must appear in it. Never assert colours, layout or the words of an error message.
- Each check must fail against a program that does nothing. Checking only that something exists, is visible, shows its starting value, or exits with 0 proves nothing.
- Every title and name is unique across the whole answer.
- An expectation waits one second at most. Do not check anything that needs the program to run or be played for a while; test that rule as a unit.
- No check may depend on the current time, randomness or the order of other checks.`;

const WEB = `Unit tests: files named tests/<name>.test.js
- Import only from "node:test", "node:assert/strict" and the modules marked [pure] in the plan, as "../src/x.js", using only their planned exports exactly as their signatures say. Never import src/main.js.
- Only this API exists: test, it, describe, beforeEach, afterEach; assert(...) and assert.ok, equal, notEqual, deepEqual, notDeepEqual, strictEqual, deepStrictEqual, throws, doesNotThrow, rejects, match. equal and deepEqual are strict. Compare fractional results with assert.ok(Math.abs(a - b) < 1e-9). Give throws only the function, since error text is not fixed.
- Every test title, edge cases included, starts with a requirement id and a space: "R2 splits the total", "R2 treats a blank bill as zero". A test titled any other way is thrown away.

UI checks: the "ui" array. Each check starts from a freshly opened page with nothing saved, so it performs its own set-up. Operate buttons, fields and lists, never a form: submit by clicking its button, or by pressing Enter in its field.
{"name": "...", "requirement": "R1", "steps": [...]}
- Steps that act: {"do":"click","target":id}, {"do":"type","target":id,"text":"..."} (replaces the whole value), {"do":"select","target":id,"value":"..."}, {"do":"press","target":id,"key":"Enter"}, {"do":"reload"} (reopens the page, saved data kept), {"do":"wait","ms":n} (rarely needed: expectations already wait up to a second; at most 1000).
- Steps that check: {"do":"expectText","target":id,"contains":"..."}, {"do":"expectNoText","target":id,"contains":"..."}, {"do":"expectValue","target":id,"equals":"..."}, {"do":"expectVisible","target":id}, {"do":"expectHidden","target":id}, {"do":"expectCount","target":id,"css":"li","count":2}.
- "target" is always a planned element id, without #. To reach something inside it add "css", a selector from the markup the plan gives, and "nth" counting from 0: {"do":"click","target":"task-list","css":"button.delete","nth":1}. Never use a class the plan does not mention. expectValue is for inputs, expectText for everything else.
- Every check ends with an expect step that comes after its last action and would be false without it.
- "cli" is [].`;

const PYTHON = `Unit tests: files named tests/test_<name>.py using unittest
- Import only the standard library and the modules marked [pure] in the plan, from the project root ("from stats import column_mean"), using only their planned exports exactly as their signatures say. Never import main.
- Every method is named test_R<n>_<words>, edge cases included, e.g. test_R2_ignores_blank_cells. A method named any other way is thrown away. Compare floats with assertAlmostEqual. Do not check exception text.

Command-line checks: the "cli" array. Each runs main.py in an empty folder that holds only "files"; its runs happen in order in that same folder, so one run can check what an earlier one saved.
{"name": "...", "requirement": "R1", "files": {"data.csv": "a,b\\n1,2\\n"}, "runs": [{"args": ["data.csv"], "stdin": "", "stdoutContains": ["2.00"], "stderrContains": [], "exitCode": 0}]}
- "stdoutLacks": ["..."] is optional: strings that must not be printed. Pair it with stdoutContains in the same run, since a program that prints nothing passes it alone.
- "args" leaves out python and main.py. Every field is present in every run; use "" or [] for nothing, and null for an exit code that does not matter.
- Every run asserts something. For a mistake that is the exit code: 2, unless the plan gives another number; stderrContains holds at most a value from the arguments, such as the file name.
- A successful run expects at least one piece of output that depends on the input. Keep each expected string short, one line, and free of guessed spacing.
- "ui" is [].`;

const FORMAT: Record<Kind, string> = {
  web: `Answer in exactly this form: one checks block holding valid JSON, then the test files. Nothing before, between or after.

=== CHECKS ===
{"ui": [{"name": "adding a guest shows it", "requirement": "R1", "steps": [{"do": "type", "target": "guest-name", "text": "Ada"}, {"do": "click", "target": "add-guest"}, {"do": "expectText", "target": "guest-list", "contains": "Ada"}]}], "cli": []}
=== END CHECKS ===
=== FILE: tests/guests.test.js ===
import { test } from "node:test";
import assert from "node:assert/strict";
import { addGuest } from "../src/guests.js";

test("R1 adds a guest at the end", () => {
  assert.deepEqual(addGuest(["Ada"], "Bo"), ["Ada", "Bo"]);
});

test("R1 leaves the list alone when the name is empty", () => {
  assert.deepEqual(addGuest(["Ada"], ""), ["Ada"]);
});
=== END FILE ===`,
  python: `Answer in exactly this form: one checks block holding valid JSON, then the test files. Nothing before, between or after.

=== CHECKS ===
{"ui": [], "cli": [{"name": "counts the words", "requirement": "R1", "files": {"in.txt": "one two two\\n"}, "runs": [{"args": ["in.txt"], "stdin": "", "stdoutContains": ["two 2"], "stderrContains": [], "exitCode": 0}]}]}
=== END CHECKS ===
=== FILE: tests/test_words.py ===
import unittest
from words import count_words


class WordTests(unittest.TestCase):
    def test_R1_counts_repeats(self):
        self.assertEqual(count_words("one two two"), {"one": 1, "two": 2})

    def test_R1_empty_text_has_no_words(self):
        self.assertEqual(count_words(""), {})
=== END FILE ===`,
};

export function testsPrompt({ spec, plan, only, problems }: StepPayloads["tests"]): Prompt {
  const web = spec.kind === "web";
  const ids = only ?? spec.requirements.map((r) => r.id);
  // Repeated last because edge cases, which have no id of their own, otherwise get titles without one.
  const naming = web
    ? `Every test() title begins with ${ids.map((id) => `"${id} "`).join(" or ")}, including those for edge cases.`
    : `Every test method name begins with ${ids.map((id) => `test_${id}_`).join(" or ")}, including those for edge cases.`;
  return {
    system: join(INTRO.replace("{surface}", web ? "UI checks" : "command-line checks"), web ? WEB : PYTHON, FORMAT[spec.kind]),
    user: join(renderSpec(spec), renderPlan(plan), only && `The program exists and is being changed. Only ${only.join(", ")} ${only.length === 1 ? "is" : "are"} new or changed, and the other requirements already have checks. Write one to four checks for each of ${only.join(", ")} and none for the others.`,
      problemsBlock(problems), `Write the checks. ${naming} The first line of your answer is === CHECKS ===`),
  };
}
