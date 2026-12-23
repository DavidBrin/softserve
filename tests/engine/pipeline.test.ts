import { describe, expect, it } from "vitest";
import { verdict } from "@/lib/engine";
import { ASK, makePlan, makeSpec, makeTests, world, type Reply } from "./fakes";

const bad = { problems: ["R4 is not owned by any file"] };
const three = (r: Reply) => [r, r, r];
const failing = (...ids: string[]) => (p: string) => `REAL ${p} ${p === "src/add.js" ? ids.map((i) => `FAIL(${i})`).join(" ") : ""}`;
const fix = (text: string, more: object = {}) => ({ rootCause: "Wrong sign", files: { "src/add.js": text }, ...more });

describe("happy path", () => {
  it("builds a web project", async () => {
    const w = world("web");
    await w.engine.start(ASK, { name: "notes.txt", text: "extra words" });
    expect(w.model.roles()).toEqual(["spec", "plan", "tests", "build", "build", "review"]);
    expect(w.s()).toMatchObject({ status: "done", stage: "package", reviewed: true, endedEarly: null, repairRounds: 0, attachment: { name: "notes.txt", chars: 11 } });
    expect(w.s().request).toBe(`${ASK}\n\nextra words`);
    expect(verdict(w.s())).toMatchObject({ headline: "3 of 3 requirements passed their checks.", passed: 3, total: 3 });
    expect(Object.keys(w.s().output!)).toEqual(expect.arrayContaining(["index.html", "tests/add.test.js", "package.json", "open-me.html", "README.md", "SPEC.md", "REPORT.md"]));
    expect(w.s().results.map((r) => r.layer)).toEqual(["static", "boot", "unit", "unit", "ui"]);
  });
  it("builds a python project", async () => {
    const w = world("python");
    await w.engine.start(ASK, null);
    expect(w.s().status).toBe("done");
    expect(verdict(w.s()).passed).toBe(3);
    expect(w.run.seen).not.toContain("ui");
    expect(Object.keys(w.s().output!)).toEqual(expect.arrayContaining(["main.py", "tests/__init__.py", "tests/test_add.py"]));
    expect(w.s().output).not.toHaveProperty("package.json");
  });
  it("passes finished files to the second batch", async () => {
    const w = world();
    await w.engine.start(ASK, null);
    const builds = w.model.calls.filter((c) => c.role === "build");
    expect(builds[1]!.payload.write).toEqual(["src/main.js"]);
    expect(Object.keys(builds[1]!.payload.existing)).toHaveLength(4);
  });
});

describe("gates", () => {
  it("retries with the problems, and the last attempt is strong and avoids the failed model", async () => {
    const w = world("web", { plan: [bad, bad] });
    await w.engine.start(ASK, null);
    const plans = w.model.calls.filter((c) => c.role === "plan");
    expect(plans.map((c) => c.opts.strong)).toEqual([false, false, true]);
    expect(plans[1]!.payload.problems).toEqual(["R4 is not owned by any file"]);
    expect(plans[2]!.opts.avoid).toBe("model-3");
    expect(w.logs()).toContain("Plan rejected: R4 is not owned by any file. Trying again.");
    expect(w.s().status).toBe("done");
  });
  it("asks again only for the files that failed", async () => {
    const w = world("web", { build: [{ files: { "src/add.js": "REAL", "src/view.js": "BAD", "styles.css": "SYNTAX", "extra.js": "x" }, truncated: [] }] });
    await w.engine.start(ASK, null);
    const second = w.model.calls.filter((c) => c.role === "build")[1]!;
    expect(second.payload.write).toEqual(["src/view.js", "styles.css", "index.html"]);
    expect(second.payload.problems).toEqual(["index.html: did not arrive", "src/view.js: has a placeholder", "styles.css: Unexpected token"]);
    expect(w.s().files).not.toHaveProperty("extra.js");
    expect(w.s().status).toBe("done");
  });
  it("does not trust a truncated file", async () => {
    const w = world("web", { build: [{ files: { "src/add.js": "REAL" }, truncated: ["src/add.js"], cut: true }] });
    await w.engine.start(ASK, null);
    expect(w.model.calls.filter((c) => c.role === "build")[1]!.payload.problems[0]).toBe("src/add.js: was cut off");
  });
});

describe("exhausted", () => {
  it.each(["spec", "plan"] as const)("%s: the run fails and shows the problems", async (role) => {
    const w = world("web", { [role]: three(bad) });
    await w.engine.start(ASK, null);
    expect(w.s()).toMatchObject({ status: "failed", stage: role, pauseReason: null, output: null });
    expect(w.s().error).toContain("R4 is not owned by any file");
    await w.engine.resume(); // "Try again"
    expect(w.s().status).toBe("done");
  });
  it("tests: continues with the valid checks", async () => {
    const partial = { value: { files: {}, ui: makeTests().ui, cli: [] }, problems: ["R1 has no test"] };
    const w = world("web", { tests: [bad, partial, bad] });
    await w.engine.start(ASK, null);
    expect(w.s().status).toBe("done");
    expect(verdict(w.s()).requirements.map((r) => r.status)).toEqual(["not checked", "not checked", "passed"]);
  });
  it("tests: with nothing valid every requirement is not checked", async () => {
    const w = world("web", { tests: three(bad) });
    await w.engine.start(ASK, null);
    expect(verdict(w.s())).toMatchObject({ passed: 0, headline: "0 of 3 requirements passed their checks." });
  });
  it("build: keeps whole files and goes to verify", async () => {
    const half = { files: { "src/add.js": "REAL", "src/view.js": "BAD but whole" } };
    const w = world("web", { build: three(half), repair: [{}] });
    await w.engine.start(ASK, null);
    expect(w.model.calls.filter((c) => c.role === "build")).toHaveLength(3);
    expect(w.s()).toMatchObject({ status: "done", endedEarly: "build", files: { "src/add.js": "REAL", "src/view.js": "BAD but whole" } });
    expect(w.memory.saves.find((s) => s.endedEarly === "build")!.best).toMatchObject({ results: [] });
    expect(w.s().best!.results.length).toBeGreaterThan(0);
  });
  it("repair that does not apply counts as a round and its problems go on", async () => {
    const w = world("web", { repair: [{ edits: [{ path: "src/add.js", search: "a", replace: "b" }] }] }, failing("unit:R1 adds"));
    await w.engine.start(ASK, null);
    const repairs = w.model.calls.filter((c) => c.role === "repair");
    expect(repairs).toHaveLength(2);
    expect(repairs[1]!.payload.problems).toEqual(["src/add.js: SEARCH text not found"]);
    expect(w.s().repairRounds).toBe(2);
    expect(verdict(w.s()).passed).toBe(3);
  });
  it("judge unreadable: the check stays failed", async () => {
    const dispute = { rootCause: "", disputes: [{ checkId: "unit:R1 adds", claim: "wrong" }] };
    const w = world("web", { repair: [dispute, dispute], judge: [{ raw: "maybe" }] }, failing("unit:R1 adds"));
    await w.engine.start(ASK, null);
    expect(w.s().excluded).toEqual([]);
    expect(w.model.roles().filter((r) => r === "judge")).toHaveLength(1);
    expect(verdict(w.s()).requirements[0]!.status).toBe("failed");
  });
  it("review unreadable: not reviewed", async () => {
    const w = world("web", { review: three(bad) });
    await w.engine.start(ASK, null);
    expect(w.s()).toMatchObject({ status: "done", reviewed: false, endedEarly: null });
    expect(w.s().output!["REPORT.md"]).toContain("The code was not reviewed.");
  });
  it("call 22: packages the best snapshot", async () => {
    // 3 spec + 3 plan + 3 tests + 12 build = 21 calls, so no repair or review may start
    const plan = { ...makePlan(), files: Array.from({ length: 16 }, (_, i) => ({ ...makePlan().files[0]!, path: `src/f${i}.js` })) };
    const none = { files: {} };
    const w = world("web", { spec: [bad, bad], plan: [bad, bad, { value: plan }], tests: [bad, bad], build: Array.from({ length: 4 }, () => [none, none, (p: any) => ({ files: Object.fromEntries(p.write.map((x: string) => [x, "REAL FAIL(unit:R1 adds)"])) })]).flat() });
    await w.engine.start(ASK, null);
    expect(w.model.calls).toHaveLength(21);
    expect(w.s()).toMatchObject({ status: "done", endedEarly: "calls", reviewed: false, repairRounds: 0 });
    expect(verdict(w.s()).passed).toBe(2);
    expect(w.s().output!["REPORT.md"]).toContain("limit of model calls");
  });
});

describe("questions", () => {
  const questions = [
    { id: "Q1", question: "Which colour?", why: "", options: ["Red", "Blue"], defaultIndex: 1 },
    { id: "Q2", question: "Save it?", why: "", options: ["Yes", "No"], defaultIndex: 0 },
  ];
  it("waits, then records answers and defaults without a model call", async () => {
    const w = world("web", { spec: [{ value: makeSpec("web", { questions }) }] });
    await w.engine.start(ASK, null);
    expect(w.s().status).toBe("asking");
    expect(w.model.calls).toHaveLength(1);
    await w.engine.answer({ Q1: " Green " });
    expect(w.s().spec!.decisions).toEqual([
      { question: "Which colour?", answer: "Green", byUser: true }, { question: "Save it?", answer: "Yes", byUser: false },
    ]);
    expect(w.model.calls[1]!.payload.spec.decisions).toHaveLength(2);
    expect(w.s().status).toBe("done");
    await w.engine.answer({ Q1: "late" });
    expect(w.s().spec!.decisions[0]!.answer).toBe("Green");
  });
  it("returns to the questions when stopped and continued", async () => {
    const w = world("web", { spec: [{ value: makeSpec("web", { questions }) }] });
    await w.engine.start(ASK, null);
    w.engine.stop();
    expect(w.s().status).toBe("stopped");
    await w.engine.resume();
    expect(w.s().status).toBe("asking");
    expect(w.model.calls).toHaveLength(1);
  });
});

describe("red check", () => {
  it("sets hollow tests aside and never runs hollow page checks again", async () => {
    const tests = makeTests();
    tests.files["tests/add.test.js"] += ' test("R2 hollow");';
    tests.ui.push({ name: "hollow look", requirement: "R3", steps: [] });
    const w = world("web", { tests: [{ value: tests }] });
    await w.engine.start(ASK, null);
    expect(w.s().excluded.map((e) => [e.id, e.why])).toEqual([["unit:R2 hollow", "hollow"], ["ui:hollow look", "hollow"]]);
    expect(w.s().results.some((r) => r.name.includes("hollow"))).toBe(false);
    expect(verdict(w.s()).passed).toBe(3);
  });
  it("needs a pass on both stub sets, and never treats a load failure as hollow", async () => {
    const w = world();
    const unit = w.run.runner.unit;
    w.run.runner.unit = async (k, files, tests) => {
      if (files.stub === "SENTINEL") return (await unit(k, files, tests)).map((r) => (r.name === "R1 adds" ? { ...r, status: "pass", cause: null } : r));
      if (files.stub === "THROWING") return [{ id: "unit:tests/add.test.js", layer: "unit", name: "tests/add.test.js", requirement: null, status: "fail", cause: "load", detail: "", file: "tests/add.test.js" }];
      return unit(k, files, tests);
    };
    await w.engine.start(ASK, null);
    expect(w.s().excluded).toEqual([]);
  });
  it("reports a requirement with only hollow checks as not checked", async () => {
    const tests = makeTests("python");
    tests.cli = [{ ...tests.cli[0]!, name: "hollow run" }];
    const w = world("python", { tests: [{ value: tests }] });
    await w.engine.start(ASK, null);
    expect(verdict(w.s()).requirements[2]!.status).toBe("not checked");
    expect(w.logs()).toContain("R3 has no usable test");
  });
  it("refuses results when the suite changed", async () => {
    const w = world("web", { build: [(p) => { w.s().tests!.ui.pop(); return { files: Object.fromEntries(p.write.map((x: string) => [x, "REAL"])) }; }] });
    await w.engine.start(ASK, null);
    expect(w.s().status).toBe("failed");
    expect(w.s().error).toContain("tests changed");
  });
});

describe("repair", () => {
  it("fixes a failure in one round", async () => {
    const w = world("web", {}, failing("unit:R1 adds"));
    await w.engine.start(ASK, null);
    expect(w.s()).toMatchObject({ repairRounds: 1, status: "done" });
    expect(verdict(w.s()).passed).toBe(3);
  });
  it("undoes a regression and tells the next round", async () => {
    const w = world("web", { repair: [fix("REAL FAIL(unit:R1 adds) FAIL(boot:start)"), fix("REAL FAIL(unit:R1 adds) FAIL(unit:R2 zero)")] }, failing("unit:R1 adds"));
    await w.engine.start(ASK, null);
    const second = w.model.calls.filter((c) => c.role === "repair")[1]!;
    expect(second.payload.files["src/add.js"]).toBe("REAL src/add.js FAIL(unit:R1 adds)");
    expect(second.payload.previousAttempt).toContain("was undone");
    expect(w.s().files["src/add.js"]).toBe("REAL src/add.js FAIL(unit:R1 adds)");
    expect(w.s().output!["src/add.js"]).toBe(w.s().files["src/add.js"]);
    expect(verdict(w.s())).toMatchObject({ passed: 2 });
  });
  it("stops early when a repair changes nothing", async () => {
    const w = world("web", { repair: [{ rootCause: "no idea" }] }, failing("unit:R1 adds"));
    await w.engine.start(ASK, null);
    expect(w.model.roles().filter((r) => r === "repair")).toHaveLength(1);
    expect(w.logs()).toContain("changed nothing");
  });
  it("skips later layers when the code does not load, and ranks that worst", async () => {
    const w = world("web", { repair: [fix("SYNTAX"), fix("SYNTAX")] }, failing("unit:R1 adds", "unit:R2 zero", "ui:shows total"));
    const skipped: number[] = [];
    const unit = w.run.runner.unit;
    w.run.runner.unit = async (k, f, t) => { if (Object.values(f).join().includes("SYNTAX")) skipped.push(1); return unit(k, f, t); };
    await w.engine.start(ASK, null);
    expect(skipped).toEqual([]);
    expect(w.logs()).toContain("4 did not run");
    expect(w.s().files["src/add.js"]).toContain("REAL");
    expect(w.s().results.every((r) => r.status !== "skipped")).toBe(true);
  });
  it("does not lose tests when a test file stops loading", async () => {
    const w = world("web", { repair: [fix("REAL NOLOAD(tests/add.test.js)"), {}] }, failing("unit:R1 adds", "unit:R2 zero"));
    await w.engine.start(ASK, null);
    // one load failure must not look better than two failing tests
    expect(w.s().files["src/add.js"]).not.toContain("NOLOAD");
  });
  it("removes a test whose dispute is upheld", async () => {
    const w = world("web", { repair: [{ disputes: [{ checkId: "unit:R1 adds", claim: "spec says 4" }] }], judge: [{ upheld: true, reason: "The spec says 4" }] }, failing("unit:R1 adds"));
    await w.engine.start(ASK, null);
    expect(w.s().excluded).toEqual([{ id: "unit:R1 adds", why: "disputed", reason: "The spec says 4" }]);
    const judge = w.model.calls.find((c) => c.role === "judge")!;
    expect(Object.keys(judge.payload).sort()).toEqual(["claim", "plan", "problems", "spec", "test"]);
    expect(judge.payload.test).toContain("R1 adds");
    expect(verdict(w.s()).requirements[0]!.status).toBe("not checked");
    expect(w.s().repairRounds).toBe(1);
  });
  it("keeps a test whose dispute is refused, and says so to the next round", async () => {
    const w = world("web", { repair: [{ disputes: [{ checkId: "unit:R1 adds", claim: "no" }, { checkId: "ui:shows total", claim: "no" }] }] }, failing("unit:R1 adds"));
    await w.engine.start(ASK, null);
    const repairs = w.model.calls.filter((c) => c.role === "repair");
    expect(repairs[1]!.payload.problems.join()).toContain("the test is right and stays");
    expect(w.model.roles().filter((r) => r === "judge")).toHaveLength(1);
    expect(verdict(w.s()).passed).toBe(3);
  });
});

describe("review", () => {
  const high = { file: "src/add.js", quote: "REAL src/add.js", requirement: "R1", severity: "high", problem: "Loses data", failure: "Close the tab" };
  const low = { ...high, severity: "low", problem: "Long name" };
  it("fixes a high finding once and re-runs everything", async () => {
    const w = world("web", { review: [{ value: [high, low] }], repair: [fix("REAL better")] });
    await w.engine.start(ASK, null);
    expect(w.model.calls.at(-1)!.payload.findings).toEqual([high]);
    expect(w.s().files["src/add.js"]).toBe("REAL better");
    expect(w.s().findings).toEqual([low]);
    expect(w.s().changedAfterReview).toEqual([high]);
    expect(w.s()).toMatchObject({ status: "done", repairRounds: 1, reviewed: true });
    expect(w.s().output!["REPORT.md"]).toContain("not reviewed a second time");
  });
  it("undoes a review fix that makes things worse and keeps the finding open", async () => {
    const w = world("web", { review: [{ value: [high] }], repair: [fix("REAL FAIL(unit:R1 adds)")] });
    await w.engine.start(ASK, null);
    expect(w.s().files["src/add.js"]).toBe("REAL src/add.js");
    expect(w.s().findings).toEqual([high]);
    expect(verdict(w.s()).passed).toBe(3);
  });
  it("only reports low findings", async () => {
    const w = world("web", { review: [{ value: [low] }] });
    await w.engine.start(ASK, null);
    expect(w.model.roles()).not.toContain("repair");
    expect(w.s().output!["REPORT.md"]).toContain("Long name");
  });
});

describe("a refusal late in the run", () => {
  const high = { file: "src/add.js", quote: "REAL src/add.js", requirement: "R1", severity: "high", problem: "Loses data", failure: "Close the tab" };
  const dispute = { files: { "src/add.js": "REAL unproven" }, disputes: [{ checkId: "unit:R1 adds", claim: "no" }] };
  it.each(["blocked", "input", "region"] as const)("%s in the review: packaged as not reviewed", async (kind) => {
    const w = world("web", { review: [kind] });
    await w.engine.start(ASK, null);
    expect(w.s()).toMatchObject({ status: "done", reviewed: false, pauseReason: null });
    expect(verdict(w.s()).passed).toBe(3);
    expect(w.s().output!["REPORT.md"]).toContain("The code was not reviewed.");
    expect(w.s().output!["REPORT.md"]).toContain(`Gemini says ${kind}`);
  });
  it.each(["blocked", "input", "region"] as const)("%s in a repair: the best snapshot is packaged", async (kind) => {
    const w = world("web", { repair: [kind] }, failing("unit:R1 adds"));
    await w.engine.start(ASK, null);
    expect(w.s().status).toBe("done");
    expect(verdict(w.s()).passed).toBe(2);
    expect(w.model.roles()).not.toContain("review");
  });
  it("in the judge: code that was never checked is not delivered", async () => {
    const w = world("web", { repair: [dispute], judge: ["blocked"] }, failing("unit:R1 adds"));
    await w.engine.start(ASK, null);
    expect(w.s().status).toBe("done");
    expect(w.s().output!["src/add.js"]).toBe("REAL src/add.js FAIL(unit:R1 adds)");
  });
  it("in the repair after the review: the review still counts and its finding stays open", async () => {
    const w = world("web", { review: [{ value: [high] }], repair: ["blocked"] });
    await w.engine.start(ASK, null);
    expect(w.s()).toMatchObject({ status: "done", reviewed: true, findings: [high] });
  });
  it("before there is a snapshot: the run fails", async () => {
    const w = world("web", { build: ["blocked"] });
    await w.engine.start(ASK, null);
    expect(w.s()).toMatchObject({ status: "failed", pauseReason: "blocked" });
  });
});

describe("what the judge is shown", () => {
  const two = () => { const t = makeTests(); t.files["tests/view.test.js"] = 'test("R2 other");'; return { value: t }; };
  const claim = (checkId: string) => ({ disputes: [{ checkId, claim: "no" }] });
  const shown = async (id: string, change: (r: any) => object) => {
    const w = world("web", { tests: [two()], repair: [claim(id)] }, failing("unit:R1 adds"));
    const unit = w.run.runner.unit;
    w.run.runner.unit = async (k, f, t) => (await unit(k, f, t)).map((r) => ({ ...r, ...(r.status === "fail" ? change(r) : {}) }));
    await w.engine.start(ASK, null);
    return w.model.calls.find((c) => c.role === "judge")!.payload.test as string;
  };
  it("the whole test file, when the title is not in it as plain text", async () => {
    const test = await shown("unit:R1 it's \"odd\" (2)", (r) => (r.name === "R1 adds" ? { id: 'unit:R1 it\'s "odd" (2)', name: 'R1 it\'s "odd" (2)' } : {}));
    expect(test).toContain('test("R2 zero")');
    expect(test).not.toContain("R2 other");
  });
  it("every test file, when nobody knows which one it was", async () => {
    const test = await shown("unit:R1 adds", () => ({ testFile: undefined }));
    expect(test).toContain("R2 zero");
    expect(test).toContain("R2 other");
  });
});

describe("a red check that cannot run", () => {
  const unavailable = (name: string): any => ({ id: `cli:${name}`, layer: "cli", name, requirement: "R3", status: "skipped", cause: null, detail: "Python could not be started", file: null });
  it("is tried once more", async () => {
    const w = world("python");
    const cli = w.run.runner.cli;
    let first = true;
    w.run.runner.cli = async (f, c) => { if (first) { first = false; return c.map((x) => unavailable(x.name)); } return cli(f, c); };
    await w.engine.start(ASK, null);
    expect(w.logs()).toContain("No test passes against an empty program");
  });
  it("is reported, and leaves no phantom tests behind", async () => {
    const w = world("python");
    const { unit, cli } = w.run.runner;
    const tries = { unit: 0, cli: 0 };
    w.run.runner.unit = async (k, f, t) => { if (!("stub" in f)) return unit(k, f, t); tries.unit++; return Object.keys(t).map((p) => ({ ...unavailable(p), id: `unit:${p}`, layer: "unit", requirement: null })); };
    w.run.runner.cli = async (f, c) => { if (!("stub" in f)) return cli(f, c); tries.cli++; return c.map((x) => unavailable(x.name)); };
    await w.engine.start(ASK, null);
    expect(tries).toEqual({ unit: 4, cli: 2 });
    expect(w.logs()).toContain("The tests could not be tried against an empty program");
    expect(w.logs()).not.toContain("No test passes against");
    expect(w.s().progress.unitTests).toEqual([]);
    expect(verdict(w.s()).passed).toBe(3);
    expect(w.s().output!["REPORT.md"]).toContain("could not be tried against an empty program");
  });
});

it("a review whose findings match no code is not a clean review", async () => {
  const w = world("web", { review: [{ value: [], notes: ["Dropped a finding whose quote is not in src/add.js: Loses data"] }] });
  await w.engine.start(ASK, null);
  expect(w.s()).toMatchObject({ reviewed: true, unmatchedFindings: 1 });
  expect(w.logs()).not.toContain("Review found no issues");
  expect(w.s().output!["REPORT.md"]).toContain("1 finding was dropped");
});

describe("call budget", () => {
  it("never passes 24 with a model that always does its worst", async () => {
    const plan = { ...makePlan(), files: Array.from({ length: 32 }, (_, i) => ({ ...makePlan().files[0]!, path: `src/f${i}.js` })) };
    const last = (good: object) => [bad, bad, good];
    const w = world("web", {
      spec: last({ value: makeSpec() }), plan: last({ value: plan }), tests: last({ value: makeTests() }),
      build: Array.from({ length: 40 }, (_, i) => (i % 3 < 2 ? { files: {} } : (p: any) => ({ files: Object.fromEntries(p.write.map((x: string) => [x, "REAL FAIL(unit:R1 adds)"])) }))),
    });
    await w.engine.start(ASK, null);
    expect(w.model.calls).toHaveLength(24);
    expect(w.s()).toMatchObject({ status: "done", endedEarly: "calls" });
    for (let i = 0; i < 3; i++) await w.engine.resume();
    expect(w.model.calls).toHaveLength(24);
  });
  it("stays within it for every random mix of answers", async () => {
    let seed = 7;
    const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let run = 0; run < 60; run++) {
      const messy = (role: string): Reply[] => Array.from({ length: 30 }, (): Reply => {
        if (rand() < 0.4) return { raw: "???" };
        if (role === "repair") return { files: rand() < 0.5 ? { "src/add.js": `REAL ${rand()} FAIL(unit:R${rand() < 0.5 ? "1 adds" : "2 zero"})` } : {}, disputes: rand() < 0.5 ? [{ checkId: "unit:R1 adds", claim: "x" }] : [] };
        if (role === "judge") return { upheld: rand() < 0.3, reason: "x" };
        if (role === "review") return { value: [{ file: "src/add.js", quote: "REAL", requirement: null, severity: "high", problem: "p", failure: "f" }] };
        return role === "spec" ? { value: makeSpec() } : role === "plan" ? { value: makePlan() } : { value: makeTests() };
      });
      const w = world("web", Object.fromEntries(["spec", "plan", "tests", "repair", "judge", "review"].map((r) => [r, messy(r)])), failing("unit:R1 adds"));
      await w.engine.start(ASK, null);
      for (let i = 0; i < 12 && w.s().status === "failed"; i++) await w.engine.resume();
      expect(w.model.calls.length).toBeLessThanOrEqual(24);
      expect(w.s().calls.length).toBe(w.model.calls.length);
      expect(["done", "failed"]).toContain(w.s().status);
      expect(w.s().repairRounds).toBeLessThanOrEqual(3);
      expect(w.model.calls.findIndex((c, i) => i >= 21 && (c.role === "repair" || c.role === "review"))).toBe(-1);
    }
  });
});
