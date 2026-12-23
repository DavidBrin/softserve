import "fake-indexeddb/auto";
import { strFromU8, unzipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { compareSnapshots, createStore, packageRun, verdict, zipFolder } from "@/lib/engine";
import { hashSuite, newState } from "@/lib/engine/state";
import type { CheckLayer, CheckResult, RunState } from "@/lib/types";
import { ASK, makePlan, makeSpec, makeTests, world } from "./fakes";

const check = (layer: CheckLayer, status: CheckResult["status"], requirement: string | null = null, name = `${requirement} x`): CheckResult =>
  ({ id: `${layer}:${name}`, layer, name, requirement, status, cause: status === "fail" ? "assert" : null, detail: status === "fail" ? "a | b\nnext" : "", file: null });
const snap = (...results: CheckResult[]) => ({ files: {}, results, label: "" });
const done = (results: CheckResult[], extra: Partial<RunState> = {}): RunState => ({
  ...newState("r", 1, ASK, ASK, null), status: "done", spec: makeSpec(), plan: makePlan(), tests: makeTests(), files: { "index.html": "x" }, best: { files: { "index.html": "x" }, results, label: "" }, ...extra,
});

describe("compareSnapshots", () => {
  it("orders by layer, then count, with skipped and unverified last", () => {
    expect(compareSnapshots(snap(check("static", "pass")), snap(check("static", "fail")))).toBeLessThan(0);
    expect(compareSnapshots(snap(check("boot", "fail")), snap(check("boot", "pass"), check("unit", "fail")))).toBeGreaterThan(0);
    expect(compareSnapshots(snap(check("unit", "skipped")), snap(check("unit", "fail", "R1"), check("unit", "fail", "R2")))).toBeGreaterThan(0);
    expect(compareSnapshots(snap(check("ui", "fail")), snap(check("ui", "fail")))).toBe(0);
    expect(compareSnapshots(snap(), snap(check("static", "fail")))).toBeGreaterThan(0);
  });
});

describe("verdict", () => {
  it("needs every check to pass, and at least one", () => {
    const v = verdict(done([check("unit", "pass", "R1"), check("ui", "fail", "R1"), check("unit", "pass", "R2"), check("ui", "skipped", "R2")]));
    expect(v.requirements.map((r) => r.status)).toEqual(["failed", "not checked", "not checked"]);
    expect(v.headline).toBe("0 of 3 requirements passed their checks.");
  });
  it("counts a test file that did not load against the requirements it names", () => {
    const load: CheckResult = { ...check("unit", "fail", null, "tests/add.test.js"), cause: "load", file: "src/add.js" };
    const statuses = (r: CheckResult) => verdict(done([check("ui", "pass", "R1"), check("ui", "pass", "R3"), r])).requirements.map((x) => x.status);
    expect(statuses(load)).toEqual(["failed", "failed", "passed"]);
    expect(statuses({ ...load, id: "unit:renamed", testFile: "tests/add.test.js" })).toEqual(["failed", "failed", "passed"]);
    expect(statuses({ ...load, status: "skipped", cause: null })).toEqual(["not checked", "not checked", "passed"]);
  });
  it("says so when the page does not start, nothing ran, or the run failed", () => {
    expect(verdict(done([check("boot", "fail"), check("unit", "pass", "R1")])).headline).toContain("did not start cleanly");
    expect(verdict(done([])).headline).toBe("No checks were run on this version.");
    expect(verdict(done([check("unit", "pass", "R1")], { status: "failed" }))).toMatchObject({ passed: 0, headline: expect.stringContaining("failed") });
    expect(verdict(newState("r", 1, ASK, ASK, null))).toMatchObject({ total: 0 });
  });
});

describe("package", () => {
  it("a failed run never reads as passed", () => {
    const out = packageRun(done([check("unit", "pass", "R1"), check("unit", "fail", "R2")]), null);
    const report = out["REPORT.md"]!;
    expect(report).toContain("**1 of 3 requirements passed their checks.**");
    expect(report).toMatch(/\| R2 \| .* \| failed \|/);
    expect(report).toMatch(/\| R3 \| .* \| not checked \|/);
    expect(report).toContain("The code was not reviewed.");
    expect(report).toContain("a \\| b next");
    expect(Object.values(out).join("\n")).not.toMatch(/all correct|all requirements passed|3 of 3/i);
  });
  it("keeps tables whole whatever the text holds", () => {
    const state = done([], { excluded: [{ id: "unit:a|b", why: "disputed", reason: "x | y \\" }] });
    state.spec!.requirements[0]!.statement = "It must show a | b\nand <b>";
    for (const doc of ["SPEC.md", "REPORT.md", "README.md"]) {
      let width = 0;
      for (const l of packageRun(state, null)[doc]!.split("\n")) {
        if (!l.startsWith("|")) { width = 0; continue; }
        const cells = l.replace(/\\\\/g, "").replace(/\\\|/g, "").split("|").length;
        if (width) expect(cells).toBe(width);
        width = cells;
      }
    }
  });
  it("describes only what is in the folder", () => {
    const without = packageRun(done([]), null), withIt = packageRun(done([]), "<html>");
    expect(without["README.md"]).not.toContain("open-me.html");
    expect(withIt["README.md"]).toContain("Double-click `open-me.html`");
    expect(withIt["README.md"]).toContain("written by AI");
    expect(JSON.parse(withIt["package.json"]!)).toMatchObject({ name: "adder", type: "module", scripts: { test: "node --test" } });
    expect(packageRun(done([], { tests: null }), null)["README.md"]).toContain("no unit tests");
    const py = packageRun(done([], { spec: makeSpec("python"), tests: makeTests("python") }), null);
    expect(py["README.md"]).toContain("python3 -m unittest");
    expect(py["README.md"]).toContain("`tests/__init__.py`");
  });
  it("records decisions, assumptions, edge cases, models and calls without overclaiming", async () => {
    const w = world();
    await w.engine.start(ASK, null);
    const report = w.s().output!["REPORT.md"]!;
    for (const text of ["A framework", "Whole numbers | only", "Accounts", "model-1", "6 model calls", "asked to cover these"]) expect(report).toContain(text);
    expect(report.split("## Edge cases")[1]!.split("##")[0]).not.toMatch(/passed|not checked|proven/);
    expect(w.s().output!["SPEC.md"]).toContain("Whole numbers \\| only");
  });
  it("shows what a passing check had to say", () => {
    const out = packageRun(done([{ ...check("ui", "pass", "R1"), detail: "Uncaught error: x is null" }]), null);
    expect(out["REPORT.md"]).toContain("Uncaught error: x is null");
  });
  it("warns in the README about tests that will fail", () => {
    const disputed = { excluded: [{ id: "unit:R3 z", why: "disputed" as const, reason: "wrong" }, { id: "unit:R2 h", why: "hollow" as const, reason: "" }, { id: "ui:p", why: "disputed" as const, reason: "" }] };
    expect(packageRun(done([check("unit", "fail", "R1"), check("ui", "fail", "R2")], disputed), null)["README.md"]).toContain("2 of these tests are expected to fail; REPORT.md says why.");
    expect(packageRun(done([check("unit", "fail", "R1")]), null)["README.md"]).toContain("1 of these tests is expected to fail; REPORT.md says why.");
    expect(packageRun(done([check("unit", "pass", "R1")]), null)["README.md"]).not.toContain("expected to fail");
    expect(packageRun(done([], { spec: makeSpec("python") }), null)["README.md"]).toContain("You need Python 3.10 or newer");
  });
  it("says when the review had findings that match no code", () => {
    const report = packageRun(done([], { reviewed: true, unmatchedFindings: 2 }), null)["REPORT.md"]!;
    expect(report).toContain("2 findings were dropped");
    expect(report).not.toContain("It reported no findings");
  });
  it("zips one folder", () => {
    const files = unzipSync(zipFolder("adder", { "src/a.js": "é", "README.md": "hi" }));
    expect(Object.keys(files)).toEqual(["adder/src/a.js", "adder/README.md"]);
    expect(strFromU8(files["adder/src/a.js"]!)).toBe("é");
    expect(() => zipFolder("adder", { "../x": "" })).toThrow("Unsafe");
  });
});

it("the suite hash ignores key order and notices any change", () => {
  const a = makeTests(), b = makeTests();
  expect(hashSuite({ cli: b.cli, ui: b.ui, files: b.files })).toBe(hashSuite(a));
  b.files["tests/add.test.js"] += " ";
  expect(hashSuite(b)).not.toBe(hashSuite(a));
});

describe("store", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const run = (id: string, updatedAt: number): RunState => ({ ...newState(id, 1, ASK, ASK, null), updatedAt });
  it("keeps runs across instances", async () => {
    const store = createStore();
    await store.save(run("a", 5));
    await store.save(run("b", 9));
    await store.save(run("a", 6));
    expect(store.persistent).toBe(true);
    expect((await createStore().latest())!.id).toBe("b");
    await store.remove("b");
    expect(await createStore().latest()).toMatchObject({ id: "a", updatedAt: 6 });
    await store.remove("a");
    expect(await store.latest()).toBeNull();
  });
  it("still has the run when the disk stops working partway", async () => {
    const store = createStore();
    await store.save(run("a", 5));
    const broken = vi.spyOn(IDBDatabase.prototype, "transaction").mockImplementation(() => { throw new Error("disk gone"); });
    expect(await store.latest()).toMatchObject({ id: "a" });
    expect(store.persistent).toBe(false);
    broken.mockRestore();
    await createStore().remove("a");
  });
  it("falls back to memory", async () => {
    vi.stubGlobal("indexedDB", { open() { throw new Error("denied"); } });
    const store = createStore();
    await store.save(run("a", 5));
    expect(store.persistent).toBe(false);
    expect((await store.latest())!.id).toBe("a");
    vi.stubGlobal("indexedDB", undefined);
    expect(createStore().persistent).toBe(false);
  });
});
