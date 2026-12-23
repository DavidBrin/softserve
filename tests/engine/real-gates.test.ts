import { expect, it } from "vitest";
import { verdict } from "@/lib/engine";
import { gates } from "@/lib/gates";
import type { FileMap } from "@/lib/types";
import { block, rawPlan, rawSpec, request } from "../gates/fixtures";
import { world, type Reply } from "./fakes";

const files: FileMap = {
  "index.html": '<!doctype html><html lang="en"><head><title>To-do</title><link rel="stylesheet" href="styles.css"></head><body><input id="new-item"><button id="add-button">Add</button><ul id="list"></ul><script type="module" src="src/main.js"></script></body></html>',
  "styles.css": "body { margin: 0; }",
  "src/main.js": 'import { addItem, Store, LIMIT } from "./store.js";\nconsole.log(addItem, Store, LIMIT, "REAL");',
  "src/store.js": "export function addItem(list, text) { return [...list, text]; } // FAIL(unit:R1 adds an item)\nexport class Store { constructor(s) { this.s = s; } }\nexport const LIMIT = 100;",
};
const unit = `import test from "node:test";
import assert from "node:assert/strict";
import { addItem } from "../src/store.js";
test("R1 adds an item", () => { assert.deepEqual(addItem([], "milk"), ["milk"]); });
`;
const checks = { ui: [
  { name: "deletes", requirement: "R2", steps: [{ do: "click", target: "add-button" }, { do: "expectText", target: "list", contains: "milk" }] },
  { name: "keeps", requirement: "R3", steps: [{ do: "reload" }, { do: "expectText", target: "list", contains: "milk" }] },
] };
const raw = (text: string) => ({ raw: text });
const written = (skip?: string): Reply => (p) => raw(p.write.filter((f: string) => f !== skip).map((f: string) => block(f, files[f]!)).join("\n"));

it("runs the whole pipeline on real model formats with the real gates", async () => {
  const w = world("web", {
    spec: [raw("not json"), raw(JSON.stringify(rawSpec()))],
    plan: [raw(JSON.stringify(rawPlan()))],
    tests: [raw(`=== CHECKS ===\n${JSON.stringify(checks)}\n=== END CHECKS ===\n${block("tests/store.test.js", unit)}`)],
    build: [written("styles.css"), written()],
    repair: [raw("ROOT CAUSE: a stray marker\n=== EDIT: src/store.js ===\n<<<<<<< SEARCH\nexport function addItem(list, text) { return [...list, text]; } // FAIL(unit:R1 adds an item)\n=======\nexport function addItem(list, text) { return [...list, text]; }\n>>>>>>> REPLACE\n=== END EDIT ===")],
    review: [raw(JSON.stringify({ findings: [{ file: "src/store.js", quote: "export const LIMIT = 100;", severity: "low", requirement: "R3", problem: "Unused limit", failure: "None" }] }))],
  }, undefined, { gates });
  const runner = w.run.runner;

  runner.inspect = async (_kind, f, plan) => gates.inspectWeb(f, plan);
  await w.engine.start(request, null);
  expect(w.s().error).toBeNull();
  expect(w.model.roles()).toEqual(["spec", "spec", "plan", "tests", "build", "build", "repair", "review"]);
  const retry = w.model.calls.filter((c) => c.role === "build")[1]!.payload;
  expect(retry.write).toEqual(["styles.css"]);
  expect(retry.problems).toEqual([expect.stringContaining("styles.css was not returned")]);
  expect(w.s().excluded).toEqual([]);
  expect(w.s().files["src/store.js"]).not.toContain("FAIL");
  expect(verdict(w.s())).toMatchObject({ passed: 3, total: 3 });
  expect(w.s().findings).toHaveLength(1);
  expect(w.s().output).toMatchObject({ "tests/store.test.js": expect.stringContaining("R1 adds an item") });
});
