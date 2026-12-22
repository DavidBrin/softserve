import { describe, expect, it } from "vitest";
import { checkFindings, gates, makeStubs, parseVerdict } from "@/lib/gates";
import { plan, pyPlan, spec } from "./fixtures";

const load = (code: string) => import(/* @vite-ignore */ "data:text/javascript," + encodeURIComponent(code));

describe("makeStubs", () => {
  it("web stubs: throwing throws, sentinel returns", async () => {
    const { throwing, sentinel } = makeStubs(plan, "web");
    expect(Object.keys(throwing).sort()).toEqual(plan.files.map((f) => f.path).sort());
    const t = await load(throwing["src/store.js"]!);
    expect(() => t.addItem([], "a")).toThrow();
    expect(() => new t.Store()).toThrow();
    expect(() => t.Store.create()).toThrow();
    expect(t.LIMIT === 9).toBe(false);
    const s = await load(sentinel["src/store.js"]!);
    expect(typeof s.addItem()).toBe("string");
    expect(typeof new s.Store({}).anything()).toBe("string");
    expect(typeof s.Store.create()).toBe("string");
    expect(typeof s.LIMIT).toBe("string");
    expect(throwing["index.html"]).toContain('<input id="new-item"');
    expect(throwing["index.html"]).toContain('src="src/main.js"');
  });
  it("python stubs include every file and a silent main", () => {
    const { throwing, sentinel } = makeStubs(pyPlan, "python");
    expect(throwing["calc.py"]).toMatch(/def add\(\*a, \*\*k\):\n\s+_fail/ );
    expect(throwing["calc.py"]).toContain("class Acc");
    expect(sentinel["calc.py"]).toMatch(/ZERO = _SENTINEL/);
    expect(sentinel["main.py"]).toMatch(/def main\(\*a, \*\*k\):\n\s+return None/);
  });
});

describe("verdict and findings", () => {
  it("parses a verdict", () => {
    expect(parseVerdict('```json\n{"upheld": true, "reason": "r"}\n```')).toEqual({ upheld: true, reason: "r" });
    expect(parseVerdict("yes")).toBeNull();
  });
  it("drops findings whose quote is not in the file", () => {
    const f = { file: "a.js", quote: "let x = 1;", requirement: "R1", severity: "high", problem: "p", failure: "f" };
    const g = checkFindings(JSON.stringify({ findings: [f, { ...f, quote: "nope" }, { ...f, file: "b.js" }] }), { "a.js": "  let x = 1;\n" }, spec);
    expect(g.value).toEqual([f]);
    expect(g.notes).toHaveLength(2);
    expect(g.problems).toEqual([]);
    expect(checkFindings("??", {}, spec).value).toBeNull();
  });
  it("exports the gates object", () => {
    expect(Object.keys(gates)).toHaveLength(15);
  });
});
