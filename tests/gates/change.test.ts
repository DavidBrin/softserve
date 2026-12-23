import { describe, expect, it } from "vitest";
import { gates } from "@/lib/gates";
import type { Plan, Spec, TestSuite } from "@/lib/types";
import { plan as basePlan, spec as baseSpec } from "../server/helpers";

const plan: Plan = { ...basePlan, ui: [...basePlan.ui, { id: "add", role: "button", purpose: "adds" }] };
const spec: Spec = baseSpec;
const ask = "Let me remove a guest, please";
const removal = { id: "R4", statement: "The page must remove a guest.", given: "Ada in the list", when: "her remove button is pressed", then: "the list is empty", quote: "remove a guest", assumption: null };
const guests = plan.files[0]!;
const change = (extra: object = {}) => ({
  cannot: "", summary: "Each guest gets a remove button.", about: "", requirements: [removal], removedRequirements: [], edgeCases: spec.edgeCases, nonGoals: spec.nonGoals, visualDirection: "", ui: [], removedUi: [], removedFiles: [], removedExports: [],
  files: [{ ...guests, exports: [...guests.exports, { name: "removeGuest", kind: "function", signature: "removeGuest(guests, name) -> string[]", behaviour: "Leaves the name out." }], requirements: ["R1", "R2", "R3", "R4"] }], ...extra,
});
const check = (extra: object = {}, request = ask, p = plan) => gates.checkChange(JSON.stringify(change(extra)), request, spec, p);

describe("checkChange", () => {
  it("merges a small change and leaves the rest alone", () => {
    const { value, problems } = check();
    expect(problems).toEqual([]);
    expect(value).toMatchObject({ requirements: ["R4"], files: ["src/guests.js"], removed: [] });
    expect(value!.spec.requirements.map((r) => r.id)).toEqual(["R1", "R2", "R3", "R4"]);
    expect(value!.spec.requirements.slice(0, 3)).toEqual(spec.requirements);
    expect(value!.plan.files.map((f) => f.path)).toEqual(plan.files.map((f) => f.path));
    expect(value!.plan.files[3]).toEqual(plan.files[3]);
    expect(value!.spec.changes).toEqual([{ request: ask, summary: "Each guest gets a remove button." }]);
  });
  it("numbers a clashing new requirement itself and keeps file mentions in step", () => {
    const { value } = check({ requirements: [{ ...removal, id: "R9" }], files: [{ ...guests, requirements: ["R1", "R2", "R3", "R9"] }] });
    expect(value!.requirements).toEqual(["R4"]);
    expect(value!.plan.files[0]!.requirements).toContain("R4");
  });
  it("ignores a requirement sent back unchanged", () => {
    expect(check({ requirements: [spec.requirements[1], removal] }).value!.requirements).toEqual(["R4"]);
  });
  it("replaces and removes requirements", () => {
    const { value } = check({ requirements: [{ ...removal, id: "R2" }], removedRequirements: ["R3"] });
    expect(value!.spec.requirements.map((r) => r.id)).toEqual(["R1", "R2"]);
    expect(value!.requirements).toEqual(["R2"]);
  });
  it("rejects words the visitor did not say, no files, and a broken import", () => {
    expect(check({ requirements: [{ ...removal, quote: "delete everyone" }] }).problems.join()).toContain("not in the change request");
    expect(check({ files: [] }).problems.join()).toContain('"files" is empty');
    expect(check({ files: [{ ...plan.files[3]!, imports: [{ from: "src/guests.js", names: ["nobody"] }] }] }).problems.join()).toContain("does not plan that export");
  });
  it("keeps what an entry for an existing file leaves out, unless it is named as removed", () => {
    const extra = { name: "removeGuest", kind: "function", signature: "removeGuest(guests, name) -> string[]", behaviour: "" };
    const file = { path: "src/guests.js", purpose: "Rules", pure: true, exports: [extra], imports: [], requirements: ["R4"] };
    const kept = check({ files: [file] }).value!.plan.files[0]!;
    expect(kept.exports.map((e) => e.name)).toEqual(["addGuest", "removeGuest"]);
    expect(kept.requirements).toEqual(["R1", "R2", "R3", "R4"]);
    const { value, problems } = check({ files: [file], removedExports: ["addGuest"] });
    expect(problems).toEqual([]);
    expect(value!.plan.files[0]!.exports.map((e) => e.name)).toEqual(["removeGuest"]);
    expect(value!.plan.files[3]!.imports).toEqual([]);
  });
  it("adds and removes files, but never the fixed ones", () => {
    const extra = { path: "src/sort.js", purpose: "Sorting", pure: true, exports: [{ name: "sort", kind: "function", signature: "sort(a) -> a", behaviour: "" }], imports: [], requirements: ["R4"] };
    const bigger = check({ files: [extra] }).value!;
    expect(bigger.files).toEqual(["src/sort.js"]);
    const smaller = gates.checkChange(JSON.stringify(change({ requirements: [], files: [], removedFiles: ["src/sort.js", "index.html"] })), "drop sorting", { ...spec }, bigger.plan);
    expect(smaller.value).toMatchObject({ removed: ["src/sort.js"], files: [] });
  });
  it("lets a change grow the plan past eight files", () => {
    const more = Array.from({ length: 6 }, (_, i) => ({ path: `src/m${i}.js`, purpose: "x", pure: true, exports: [], imports: [], requirements: ["R4"] }));
    expect(check({ files: more }).problems).toEqual([]);
  });
  it("passes on a refusal without judging the rest", () => {
    expect(check({ cannot: "A page cannot send email.", requirements: [], files: [] })).toMatchObject({ value: { cannot: "A page cannot send email." }, problems: [] });
  });
});

const suite: TestSuite = {
  files: { "tests/guests.test.js": 'import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { addGuest } from "../src/guests.js";\ntest("R1 adds", () => { assert.deepEqual(addGuest([], "Ada"), ["Ada"]); });\ntest("R2 keeps order", () => { assert.deepEqual(addGuest(["Ada"], "Bo"), ["Ada", "Bo"]); });\n' },
  ui: [{ name: "shows", requirement: "R1", steps: [{ do: "click", target: "add" }, { do: "expectText", target: "guest-list", contains: "Ada" }] }, { name: "third", requirement: "R3", steps: [{ do: "click", target: "add" }, { do: "expectText", target: "guest-list", contains: "Bo" }] }], cli: [],
};
describe("keeping old checks", () => {
  it("drops only the checks of changed requirements", () => {
    const kept = gates.keepTests(suite, spec, plan, ["R2"]);
    expect(kept.files["tests/guests.test.js"]).toContain("R1 adds");
    expect(kept.files["tests/guests.test.js"]).not.toContain("R2 keeps order");
    expect(kept.ui).toEqual(suite.ui);
    expect(gates.keepTests(suite, spec, plan, [])).toEqual(suite);
  });
  it("drops checks that point at something no longer planned", () => {
    expect(gates.keepTests(suite, spec, { ...plan, ui: plan.ui.filter((u) => u.id !== "add") }, []).ui).toEqual([]);
    const renamed = { ...plan, files: plan.files.map((f) => ({ ...f, exports: f.exports.map((e) => ({ ...e, name: "invite" })) })) };
    expect(gates.keepTests(suite, spec, renamed, []).files).toEqual({});
  });
  it("ignores new checks for requirements that already have theirs", () => {
    const raw = `=== CHECKS ===\n${JSON.stringify({ ui: suite.ui })}\n=== END CHECKS ===\n=== FILE: tests/guests.test.js ===\n${suite.files["tests/guests.test.js"]}=== END FILE ===`;
    const { value, problems } = gates.checkTests(raw, spec, plan, ["R3"]);
    expect(problems).toEqual([]);
    expect(value).toEqual({ files: {}, ui: [suite.ui[1]], cli: [] });
    expect(gates.checkTests(raw, { ...spec, requirements: [...spec.requirements, { ...spec.requirements[0]!, id: "R4" }] }, plan, ["R4"])).toMatchObject({ value: null, problems: [expect.stringContaining("R4 has no check")] });
  });
  it("adds new checks beside old ones of the same name", () => {
    const both = gates.mergeTests(suite, { files: { "tests/guests.test.js": "new" }, ui: [suite.ui[0]!], cli: [] });
    expect(Object.keys(both.files)).toEqual(["tests/guests.test.js", "tests/guests-2.test.js"]);
    expect(both.ui.map((c) => c.name)).toEqual(["shows", "third", "shows (2)"]);
    expect(Object.keys(gates.mergeTests({ files: { "tests/test_a.py": "" }, ui: [], cli: [] }, { files: { "tests/test_a.py": "" }, ui: [], cli: [] }).files)[1]).toBe("tests/test_a_2.py");
  });
});
