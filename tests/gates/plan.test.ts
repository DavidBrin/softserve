import { describe, expect, it } from "vitest";
import { batches, checkPlan } from "@/lib/gates";
import { plan, pyPlan, rawPlan, spec } from "./fixtures";

const run = (p: unknown) => checkPlan(JSON.stringify(p), spec);

describe("checkPlan", () => {
  it("accepts a good plan", () => {
    const g = run(rawPlan());
    expect(g.problems).toEqual([]);
    expect(g.value!.files).toHaveLength(4);
  });
  it("repairs paths, ids, missing shell files and junk entries", () => {
    const p = rawPlan();
    p.files[2]!.path = "./src/main.js";
    p.files[2]!.imports = [{ from: "./store.js", names: ["addItem"] }, { from: "src/store.js", names: [] }];
    p.ui[0]!.id = "#newItem";
    p.files.splice(1, 1);
    p.files.push({ path: "tests/store.test.js", purpose: "", pure: false, exports: [], imports: [], requirements: [] });
    p.files.push({ path: "README.md", purpose: "", pure: false, exports: [], imports: [], requirements: [] });
    const g = run(p);
    expect(g.problems).toEqual([]);
    expect(g.value!.files.map((f) => f.path).sort()).toEqual(["index.html", "src/main.js", "src/store.js", "styles.css"]);
    expect(g.value!.files.find((f) => f.path === "src/main.js")!.imports).toEqual([{ from: "src/store.js", names: ["addItem"] }]);
    expect(g.value!.ui[0]!.id).toBe("new-item");
  });
  it.each([
    ["unsafe path", (p: ReturnType<typeof rawPlan>) => { p.files[3]!.path = "../x.js"; }, /\.\.\/x\.js/],
    ["bad extension", (p: ReturnType<typeof rawPlan>) => { p.files[3]!.path = "src/store.ts"; }, /store\.ts/],
    ["missing entry", (p: ReturnType<typeof rawPlan>) => { p.files.splice(2, 1); }, /src\/main\.js/],
    ["unknown export", (p: ReturnType<typeof rawPlan>) => { p.files[2]!.imports[0]!.names.push("nope"); }, /nope/],
    ["cycle", (p: ReturnType<typeof rawPlan>) => { p.files[3]!.imports = [{ from: "src/main.js", names: [] }]; p.files[3]!.imports[0]!.names.push("go"); (p.files[2]!.exports as unknown[]).push({ name: "go", kind: "function" }); }, /cycle/i],
    ["unowned requirement", (p: ReturnType<typeof rawPlan>) => { p.files[3]!.requirements = []; }, /R3/],
    ["no pure module", (p: ReturnType<typeof rawPlan>) => { p.files[3]!.pure = false; }, /pure/],
    ["case duplicate", (p: ReturnType<typeof rawPlan>) => { p.files.push({ ...p.files[3]!, path: "src/Store.js" }); }, /case/],
  ])("rejects %s", (_n, mutate, re) => {
    const p = rawPlan();
    mutate(p);
    const g = run(p);
    expect(g.value).toBeNull();
    expect(g.problems.join("\n")).toMatch(re);
  });
  it("handles python", () => {
    const g = checkPlan(JSON.stringify(pyPlan), { ...spec, kind: "python" });
    expect(g.problems).toEqual([]);
  });
});

describe("batches", () => {
  it("orders dependencies first, at most 4, shell no later than the entry", () => {
    const extra = ["a", "b", "c"].map((n) => ({ path: `src/${n}.js`, purpose: "", pure: true, exports: [], imports: [], requirements: [] }));
    const b = batches({ ...plan, files: [...plan.files, ...extra] });
    const order = b.flat();
    expect(order).toHaveLength(7);
    expect(b.every((x) => x.length <= 4)).toBe(true);
    const at = (p: string) => b.findIndex((x) => x.includes(p));
    expect(order.indexOf("src/store.js")).toBeLessThan(order.indexOf("src/main.js"));
    expect(at("index.html")).toBeLessThanOrEqual(at("src/main.js"));
    expect(at("styles.css")).toBeLessThanOrEqual(at("src/main.js"));
  });
});
