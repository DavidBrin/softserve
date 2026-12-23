import { describe, expect, it } from "vitest";
import { createEngine, verdict } from "@/lib/engine";
import { ASK, fakeGates, world, type Reply } from "./fakes";
import type { Role } from "@/lib/types";

async function finished(queue: Partial<Record<Role, Reply[]>> = {}, kind: "web" | "python" = "web") {
  const w = world(kind, queue);
  await w.engine.start(ASK, null);
  const first = structuredClone(w.s());
  w.model.calls.length = 0;
  return { ...w, first };
}
const CHANGE = "also do the fourth thing";
const three = (r: Reply) => [r, r, r];
const fresh = { value: { files: {}, ui: [{ name: "fourth", requirement: "R4", steps: [] }], cli: [] } };
const again: Reply[] = [{ value: { files: { "tests/add.test.js": 'test("R1 adds", ...)' }, ui: [{ name: "second", requirement: "R2", steps: [] }, { name: "third", requirement: "R3", steps: [] }], cli: [] } }, fresh];

describe("changing a finished version", () => {
  it("plans a small change, writes checks for it, edits the files and runs everything", async () => {
    const w = await finished({ tests: [...again] });
    await w.engine.edit(CHANGE, { name: "n.txt", text: "more words" });
    expect(w.model.roles()).toEqual(["change", "tests", "edit", "review"]);
    expect(w.model.calls[1]!.payload.only).toEqual(["R4"]);
    expect(w.s()).toMatchObject({ status: "done", message: CHANGE, request: `${CHANGE}\n\nmore words`, edit: { number: 2, summary: "It also does R4." }, turns: [{ message: ASK, attachment: null }] });
    expect(w.s().files["src/add.js"]).toBe("REAL edited src/add.js");
    expect(w.s().files["index.html"]).toBe(w.first.files["index.html"]);
    expect(w.s().tests!.ui.map((c) => c.name)).toEqual(["second", "third", "fourth"]);
    expect(verdict(w.s())).toMatchObject({ passed: 4, total: 4 });
    expect(w.s().output!["REPORT.md"]).toContain("## This change");
    expect(w.s().calls).toHaveLength(4);
  });
  it("keeps only the new run, with one older version inside it", async () => {
    const w = await finished();
    await w.engine.edit(CHANGE, null);
    const second = w.s().id;
    expect([...w.memory.runs.keys()]).toEqual([second]);
    expect(w.s().previous).toMatchObject({ id: w.first.id, status: "done", previous: null });
    await w.engine.edit("and one more thing", null);
    expect([...w.memory.runs.keys()]).toEqual([w.s().id]);
    expect(w.s().previous).toMatchObject({ id: second, previous: null });
    expect(w.s().turns!.map((t) => t.message)).toEqual([ASK, CHANGE]);
    expect(w.s().edit!.number).toBe(3);
  });
  it("undo brings back exactly what was there, also from storage", async () => {
    const w = await finished();
    await w.engine.edit(CHANGE, null);
    const saved = structuredClone(w.s());
    await w.engine.undo();
    expect(w.s()).toMatchObject({ id: w.first.id, status: "done", files: w.first.files, output: w.first.output });
    expect([...w.memory.runs.keys()]).toEqual([w.first.id]);
    const reloaded = createEngine({ gates: fakeGates(), call: w.model.call, runner: w.run.runner, store: w.memory.store });
    await w.memory.store.save(saved);
    await reloaded.undo(saved);
    expect(reloaded.state()).toMatchObject({ id: w.first.id, status: "done" });
  });
  it("tells the model what was already failing, and says so when there was nothing to change", async () => {
    const w = await finished({ build: [(p) => ({ files: Object.fromEntries(p.write.map((f: string) => [f, `REAL ${f} ${f === "src/add.js" ? "FAIL(boot:start)" : ""}`])) })], repair: three({ files: {} }), edit: three({ files: {} }) });
    await w.engine.edit("fix the thing that fails", null);
    for (const c of w.model.calls.filter((x) => x.role === "change" || x.role === "edit")) expect(c.payload.known).toEqual(['Failing check "start": expected 3, got 4']);
    expect(w.s().error).toContain("may already do this");
  });
  it("skips new checks when no requirement changes", async () => {
    const w = await finished();
    const { spec, plan } = w.s();
    w.model.calls.length = 0;
    const calls = w.model.call;
    const engine = createEngine({ gates: fakeGates(), runner: w.run.runner, store: w.memory.store, call: (role, p, o) => role === "change"
      ? Promise.resolve({ text: JSON.stringify({ value: { cannot: "", summary: "Bigger.", spec, plan, requirements: [], files: ["styles.css"], removed: [] } }), truncated: false, usage: { model: "m", inputTokens: 1, outputTokens: 1, ms: 1 } })
      : calls(role, p, o) });
    await engine.resume(w.s());
    await engine.edit("make all of the text bigger", null);
    expect(w.model.roles()).toEqual(["edit", "review"]);
    expect(engine.state()).toMatchObject({ status: "done", tests: w.first.tests });
  });
  it("throws away an edit that does not fit and asks again with the reason", async () => {
    const w = await finished({ edit: [{ edits: [{ path: "src/add.js", search: "x", replace: "y" }] }, { files: { "src/add.js": "SYNTAX" } }] });
    await w.engine.edit(CHANGE, null);
    const edits = w.model.calls.filter((c) => c.role === "edit");
    expect(edits.map((c) => c.payload.files["src/add.js"])).toEqual(three("REAL src/add.js" as never));
    expect(edits[1]!.payload.problems).toEqual(["src/add.js: SEARCH text not found"]);
    expect(edits[2]!.payload.problems.join()).toContain("Unexpected token");
    expect(edits[2]!.opts.strong).toBe(true);
    expect(w.s().status).toBe("done");
  });
  it("fails without touching the old version when the edit never fits, does nothing, or cannot be done", async () => {
    for (const queue of [{ edit: three({ files: {} }) }, { change: three({ problems: ["no"] }) }, { change: [{ value: { cannot: "A page cannot send email." } }] }]) {
      const w = await finished(queue);
      await w.engine.edit(CHANGE, null);
      expect(w.s()).toMatchObject({ status: "failed", previous: { files: w.first.files } });
      expect(w.s().error).toBeTruthy();
      await w.engine.undo();
      expect(w.s()).toMatchObject({ status: "done", files: w.first.files });
    }
  });
  it("repairs a change that breaks an old check", async () => {
    const w = await finished({ edit: [{ files: { "src/add.js": "REAL FAIL(boot:start)" } }] });
    await w.engine.edit(CHANGE, null);
    expect(w.model.roles()).toEqual(["change", "tests", "edit", "repair", "review"]);
    expect(w.s()).toMatchObject({ status: "done", repairRounds: 1 });
  });
  it("stops, then goes on from the same step", async () => {
    let release = () => {};
    const w = await finished({ edit: [() => new Promise((r) => { release = () => r({ files: {} }); })] });
    const going = w.engine.edit(CHANGE, null);
    await expect.poll(() => w.model.roles()).toContain("edit");
    w.engine.stop();
    release();
    await going;
    expect(w.s()).toMatchObject({ status: "stopped", progress: { step: "edit" } });
    await w.engine.resume();
    expect(w.s().status).toBe("done");
    expect(w.model.roles()).toEqual(["change", "tests", "edit", "edit", "review"]);
  });
  it("refuses without a finished version, and with nothing to go on", async () => {
    await expect(world().engine.edit(CHANGE, null)).rejects.toThrow("no finished version");
    const w = await finished();
    await expect(w.engine.edit("", null)).rejects.toThrow();
    expect(w.s().id).toBe(w.first.id);
  });
  it("works for python", async () => {
    const w = await finished({ change: [(p) => ({ value: { cannot: "", summary: "s", spec: p.spec, plan: p.plan, requirements: ["R1"], files: ["add.py"], removed: [] } })] }, "python");
    await w.engine.edit(CHANGE, null);
    expect(w.s()).toMatchObject({ status: "done", files: { "add.py": "REAL edited add.py" } });
  });
});
