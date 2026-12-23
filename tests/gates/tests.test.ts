import { describe, expect, it } from "vitest";
import { checkTests, uncovered } from "@/lib/gates";
import { block, plan, pyPlan, spec } from "./fixtures";

const checks = (o: unknown) => `=== CHECKS ===\n${JSON.stringify(o)}\n=== END CHECKS ===\n`;
const ui = [
  { name: "adds", requirement: "R1", steps: [{ do: "type", target: "new-item", text: "milk" }, { do: "click", target: "#add-button" }, { do: "expectText", target: "list", contains: "milk" }] },
  { name: "deletes", requirement: "R2", steps: [{ do: "expectCount", target: "list", css: "li", count: 0 }] },
];
const unit = `import { test } from "node:test";
import assert from "node:assert";
import { addItem } from "../src/store.js";
test("R3: keeps", () => { assert.deepEqual(addItem([], "a"), ["a"]); });
`;
const run = (raw: string) => checkTests(raw, spec, plan);

describe("checkTests (web)", () => {
  it("accepts and repairs", () => {
    const g = run(checks({ ui }) + block("tests/store.test.js", unit));
    expect(g.problems).toEqual([]);
    expect(g.value!.files["tests/store.test.js"]).toContain('"node:assert/strict"');
    expect(g.value!.files["tests/store.test.js"]).toContain('test("R3 keeps"');
    expect(g.value!.ui).toHaveLength(2);
    expect(g.value!.ui[0]!.steps[1]).toEqual({ do: "click", target: "add-button" });
  });
  it.each([["fenced", "```json\n", "\n```\n"], ["bare", "", "\n"]])("reads %s checks whose markers were forgotten, with test files after them", (_n, open, close) => {
    const g = run(open + JSON.stringify({ ui }) + close + block("tests/store.test.js", unit));
    expect(g.problems).toEqual([]);
    expect(g.value!.ui).toHaveLength(2);
    expect(Object.keys(g.value!.files)).toEqual(["tests/store.test.js"]);
  });
  it("names a requirement with no check", () => {
    const g = run(checks({ ui }));
    expect(g.problems).toContain('R3 has no check; add a ui or unit check with requirement "R3"');
    expect(g.value!.ui).toHaveLength(2);
  });
  it("drops only the invalid parts", () => {
    const bad = unit + 'test("no prefix", () => {});\ntest("R1 loose", () => { assert.fail("x"); });\n';
    const badUi = [...ui, { name: "no expect", requirement: "R1", steps: [{ do: "click", target: "add-button" }] }, { name: "ghost", requirement: "R1", steps: [{ do: "expectVisible", target: "ghost" }] }];
    const g = run(checks({ ui: badUi }) + block("tests/store.test.js", bad) + block("tests/bad.test.js", 'import fs from "node:fs";\ntest("R1 x", () => {});'));
    expect(Object.keys(g.value!.files)).toEqual(["tests/store.test.js"]);
    expect(g.value!.files["tests/store.test.js"]).not.toMatch(/no prefix|loose/);
    expect(g.value!.ui.map((c) => c.name)).toEqual(["adds", "deletes"]);
    const p = g.problems.join("\n");
    for (const re of [/no prefix/, /assert\.fail/, /no expect/, /ghost/, /node:fs/]) expect(p).toMatch(re);
  });
  it("rejects imports of impure modules and unplanned names", () => {
    const g = run(block("tests/a.test.js", 'import { test } from "node:test";\nimport { nope } from "../src/store.js";\ntest("R1 x", () => {});') + block("tests/b.test.js", 'import "../src/main.js";'));
    expect(g.problems.join("\n")).toMatch(/nope/);
    expect(g.problems.join("\n")).toMatch(/main\.js/);
    expect(g.value).toBeNull();
  });
  it("reports syntax errors with a line", () => {
    expect(run(block("tests/a.test.js", "test(")).problems.join()).toMatch(/tests\/a\.test\.js.*line \d/);
  });
  it("counts coverage without excluded checks", () => {
    const g = run(checks({ ui }) + block("tests/store.test.js", unit));
    expect(uncovered(spec, g.value!, [])).toEqual([]);
    expect(uncovered(spec, g.value!, [{ id: "ui:adds" }, { id: "unit:R3 keeps" }])).toEqual(["R1", "R3"]);
    expect(uncovered(spec, g.value!, [{ id: "unit:tests/store.test.js" }])).toEqual(["R3"]);
  });
});

describe("checkTests (python)", () => {
  const py = `import unittest
import calc
from calc import add

class T(unittest.TestCase):
    def test_R1_adds(self):
        self.assertEqual(add(1, 2), 3)

    def test_bad(self):
        self.assertTrue(calc.nope())

    def test_r2_acc(self):
        calc.Acc()
`;
  const pySpec = { ...spec, kind: "python" as const };
  it("keeps valid methods and checks cli runs", () => {
    const g = checkTests(checks({ cli: [{ name: "runs", requirement: "R3", runs: [{ args: ["add"] }, { args: [], stdoutContains: "3", stdoutLacks: "4" }] }, { name: "empty", requirement: "R3", runs: [{ args: [] }] }] }) + block("tests/test_calc.py", py), pySpec, pyPlan);
    expect(g.value!.files["tests/test_calc.py"]).toContain("def test_R2_acc");
    expect(g.value!.files["tests/test_calc.py"]).not.toContain("test_bad");
    expect(g.value!.cli).toHaveLength(1);
    expect(g.value!.cli[0]!.runs[0]).toMatchObject({ exitCode: 0, stdin: "" });
    expect(g.value!.cli[0]!.runs[1]).toMatchObject({ stdoutContains: ["3"], stdoutLacks: ["4"], exitCode: null });
    expect(g.problems.join("\n")).toMatch(/test_bad/);
    expect(g.problems.join("\n")).toMatch(/empty/);
  });
  it("rejects non-pure imports", () => {
    const g = checkTests(block("tests/test_a.py", "import unittest\nfrom main import main\n"), pySpec, pyPlan);
    expect(g.problems.join()).toMatch(/main/);
  });
});
