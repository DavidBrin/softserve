import { expect, test } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { CheckResult, FileMap, UiCheck, UiStep } from "../src/lib/types";
import { brief, open, TODO, using, web } from "./runner-fixtures";

test.beforeEach(({ page }) => open(page));
const ui = (page: Parameters<typeof open>[0], files: FileMap, checks: UiStep[][], limits = {}): Promise<CheckResult[]> =>
  using(page, (lib, a) => lib.createRunner({ limits: a.limits }).ui(a.files, a.checks), { files, limits, checks: checks.map((steps, i): UiCheck => ({ name: `c${i + 1}`, requirement: "R1", steps })) });
const unit = (page: Parameters<typeof open>[0], files: FileMap, tests: FileMap, limits = {}): Promise<CheckResult[]> =>
  using(page, (lib, a) => lib.createRunner({ limits: a.limits }).unit("web", a.files, a.tests), { files, tests, limits });
const say = (text: string): UiStep[] => [{ do: "type", target: "new-item", text }, { do: "press", target: "new-item", key: "Enter" }];

test("a form-based to-do app: enter, click, filter, delete, reload", async ({ page }) => {
  const started = Date.now();
  const r = await ui(page, TODO, [
    [...say("Buy milk"), { do: "expectText", target: "list", contains: "Buy milk" }, { do: "expectValue", target: "new-item", equals: "" }, { do: "reload" }, { do: "expectCount", target: "list", css: "li", count: 1 }, { do: "expectText", target: "left", contains: "1 left" }],
    [{ do: "expectCount", target: "list", css: "li", count: 0 }, { do: "type", target: "new-item", text: "A" }, { do: "click", target: "add-form", css: "button" }, ...say("B"),
      { do: "click", target: "list", css: "input" }, { do: "expectText", target: "left", contains: "1 left" }, { do: "select", target: "filter", value: "open" }, { do: "expectNoText", target: "list", contains: "A" },
      { do: "select", target: "filter", value: "all" }, { do: "click", target: "list", css: ".delete", nth: 1 }, { do: "expectNoText", target: "list", contains: "B" }, { do: "expectCount", target: "list", css: "li", count: 1 }],
    [{ do: "press", target: "new-item", key: "Enter" }, { do: "expectCount", target: "list", css: "li", count: 0 }],
    [...say("x"), { do: "expectText", target: "left", contains: "5 left" }],
    [{ do: "click", target: "nope" }],
  ]);
  console.log(`[${test.info().project.name}] UI: ${Math.round((Date.now() - started) / 6)} ms per check`);
  expect(brief(r)).toEqual(["boot:start pass", "ui:c1 pass", "ui:c2 pass", "ui:c3 pass", "ui:c4 fail assert", "ui:c5 fail assert"]);
  expect(r[4]!.detail).toContain(`Step 3 of 3 failed: expect #left to show "5 left"`);
  expect(r[4]!.detail).toContain(`its text is "1 left"`);
  expect(r[5]!.detail).toContain("Ids on the page: add-form, new-item, filter, list, left");
  expect(await page.locator("iframe").count()).toBe(0);
});

test("a game loop and held keys run in the invisible frame", async ({ page }) => {
  const files = web(`<canvas id="board" width="200" height="50" tabindex="0"></canvas><output id="score">0</output><p id="x">0</p>`, `
const keys = {}; let x = 0, n = 0;
addEventListener("keydown", (e) => { keys[e.code] = true; }); addEventListener("keyup", (e) => { keys[e.code] = false; });
(function frame() { n++; if (keys.ArrowRight) x++; document.getElementById("score").value = n > 20 ? "running" : "0"; document.getElementById("x").textContent = x > 0 ? "moved" : "still"; requestAnimationFrame(frame); })();`);
  expect(brief(await ui(page, files, [[{ do: "expectText", target: "score", contains: "running" }, { do: "press", target: "board", key: "ArrowRight" }, { do: "expectText", target: "x", contains: "moved" }]]))).toEqual(["boot:start pass", "ui:c1 pass"]);
});

test("endless loops and errors in handlers are named by file and line", async ({ page }) => {
  const files = web(`<button id="spin">Spin</button><button id="bad">Bad</button><button id="later">Later</button><p id="out">ready</p>`, `import { spin } from "./work.js";
const out = document.getElementById("out");
document.getElementById("spin").onclick = () => { spin(); out.textContent = "done"; };
document.getElementById("bad").onclick = () => {
  out.missing.x = 1;
};
document.getElementById("later").onclick = async () => { for (;;) await null; };`, { "src/work.js": `export function spin() {\n  let i = 0;\n  while (i >= 0) i++, i--;\n}` });
  const r = await ui(page, files, [
    [{ do: "click", target: "spin" }, { do: "expectText", target: "out", contains: "done" }],
    [{ do: "click", target: "bad" }, { do: "expectText", target: "out", contains: "done" }],
    [{ do: "click", target: "later" }, { do: "expectText", target: "out", contains: "done" }],
  ]);
  expect(brief(r)).toEqual(["boot:start pass", "ui:c1 fail timeout", "ui:c2 fail throw", "ui:c3 fail timeout"]);
  expect(r[1]!.detail).toContain("the loop at src/work.js line 3");
  expect(r[1]!.file).toBe("src/work.js");
  expect(r[2]!.detail).toContain("TypeError");
  expect(r[2]!.detail).toContain("src/main.js line 5");
  expect(r[3]!.detail).toContain("the loop at src/main.js line 7");
});

test("boot reports crashes, blank pages, broken links and missing tags", async ({ page }) => {
  const boot = async (files: FileMap, checks: UiStep[][] = []) => ui(page, files, checks);
  const crash = (await boot(web("<p id=a>hi</p>", "const a = 1;\nnull.f();")))[0]!;
  expect([crash.status, crash.cause, crash.file]).toEqual(["fail", "throw", "src/main.js"]);
  expect(crash.detail).toContain("src/main.js line 2");
  expect((await boot(web("", "")))[0]!.detail).toContain("The page is blank");
  const broken = await boot(web("<p id=a>hi</p>", `import { nope } from "./a.js";`, { "src/a.js": "export const yes = 1;" }), [[{ do: "expectVisible", target: "a" }]]);
  expect(brief(broken)).toEqual(["boot:start fail load", "ui:c1 skipped"]);
  expect(broken[0]!.detail).toContain(`imports "nope" from src/a.js`);
  const untagged = await boot({ "index.html": "<p id=a>hi", "styles.css": "p{color:red}", "src/main.js": "document.title='x'" }, [[{ do: "expectVisible", target: "a" }]]);
  expect(brief(untagged)).toEqual(["boot:start fail load", "ui:c1 pass"]);
  expect(untagged[0]!.detail).toContain("never loads src/main.js");
  expect(untagged[0]!.detail).toContain("never loads styles.css");
  const inline = (await boot({ "index.html": "<!DOCTYPE html>\n<p>hi</p>\n<script>\n\nnull.x\n</script>" }))[0]!;
  expect(inline.detail).toContain(test.info().project.name === "webkit" ? "inside index.html" : "index.html line 5");
  expect((await boot({}))[0]!.detail).toContain("index.html: does not exist");
});

test("odd file contents, project data, stand-ins and in-app reloads", async ({ page }) => {
  const files = web(`<p id="out"></p><button id="ask">Ask</button><button id="again">Again</button><a id="go" href="#/two">two</a><div id="box" hidden>secret</div>`, `
import data from "./data.json" with { type: "json" };
const out = document.getElementById("out");
out.textContent = "</script><!-- \u2028 $& " + data.word + " " + (localStorage.visits ?? "none");
fetch("./src/data.json").then((r) => r.json()).then((d) => { out.textContent += " fetched " + d.word; });
fetch("./api/things").catch(() => {});
document.getElementById("ask").onclick = () => { alert("x"); out.textContent = confirm("?") + "|" + prompt("n", "dflt") + "|" + prompt("n") + "|"; };
document.getElementById("again").onclick = () => { localStorage.visits = "one"; location.reload(); };
addEventListener("hashchange", () => { out.textContent = "at " + location.hash; });`, { "src/data.json": `{"word":"</script>"}` });
  const r = await ui(page, files, [
    [{ do: "expectText", target: "out", contains: "</script><!-- $& </script> none fetched </script>" }, { do: "expectHidden", target: "box" }, { do: "expectNoText", target: "box", contains: "secret" }],
    [{ do: "click", target: "ask" }, { do: "expectText", target: "out", contains: "true|dflt||" }],
    [{ do: "click", target: "again" }, { do: "expectText", target: "out", contains: "one" }],
    [{ do: "click", target: "go" }, { do: "expectText", target: "out", contains: "at #/two" }],
    [{ do: "expectText", target: "out", contains: "never" }],
  ]);
  expect(brief(r)).toEqual(["boot:start pass", "ui:c1 pass", "ui:c2 pass", "ui:c3 pass", "ui:c4 pass", "ui:c5 fail assert"]);
  expect(r[5]!.detail).toContain(`fetch("./api/things") failed: there is no network here`);
});

test("a frame that dies still gives one result per check, and overlapping calls stay apart", async ({ page }) => {
  const gone = web(`<p id="a">hi</p><button id="b">b</button>`, `document.getElementById("b").onclick = () => { location.href = "data:text/html,bye"; };`);
  const [dead, todo, again] = await Promise.all([
    ui(page, gone, [[{ do: "click", target: "b" }, { do: "wait", ms: 300 }, { do: "expectVisible", target: "a" }], [{ do: "expectVisible", target: "a" }]], { ui: 2500 }),
    ui(page, TODO, [[...say("one"), { do: "expectText", target: "left", contains: "1 left" }]]),
    ui(page, TODO, [[...say("two"), ...say("three"), { do: "expectText", target: "left", contains: "2 left" }]]),
  ]);
  expect(dead.map((r) => r.id)).toEqual(["boot:start", "ui:c1", "ui:c2"]);
  expect(dead[1]!.cause === null || dead[1]!.cause === "timeout").toBe(true); // browsers may refuse the navigation
  expect(brief(todo)).toEqual(["boot:start pass", "ui:c1 pass"]);
  expect(brief(again)).toEqual(["boot:start pass", "ui:c1 pass"]);
});

test("unit tests: the test API, causes and messages", async ({ page }) => {
  const r = await unit(page, { "src/m.js": `export const add = (a, b) => a + b;\nexport const boom = () => {\n  throw new RangeError("too big");\n};\nexport const slow = async () => { await new Promise((r) => setTimeout(r, 20)); throw new TypeError("late"); };` }, {
    "tests/a.test.js": `import { test, it, describe, beforeEach, afterEach } from "node:test";
import assert, { equal } from "node:assert/strict";
import { add, boom, slow } from "../src/m.js";
let log = [];
beforeEach(() => { log = ["outer"]; });
describe("group", () => {
  beforeEach(() => log.push("inner"));
  describe("deep", () => { it("R1 hooks nest", () => assert.deepEqual(log, ["outer", "inner"])); });
  afterEach(() => { log = []; });
});
test("R2 all assertions", async () => {
  assert(true); assert.ok(1); equal(add(1, 2), 3); assert.notEqual(1, 2); assert.strictEqual("a", "a");
  assert.deepStrictEqual({ a: [1, { b: new Map([["k", new Set([1])]]) }], d: new Date(5) }, { a: [1, { b: new Map([["k", new Set([1])]]) }], d: new Date(5) });
  assert.notDeepEqual([1], ["1"]); assert.notDeepEqual({ a: undefined }, {});
  assert.throws(boom); assert.throws(boom, RangeError); assert.throws(boom, /too big/); assert.throws(boom, { name: "RangeError", message: "too big" }); assert.throws(boom, (e) => e instanceof RangeError);
  assert.doesNotThrow(() => add(1, 1)); await assert.rejects(slow(), TypeError); await assert.rejects(slow, { message: /late/ }); assert.match("abc", /b/);
});
test("R3 differs", () => { assert.deepEqual({ items: [{ done: false }] }, { items: [{ done: true }] }); });
test("R4 throws", () => { boom(); });
test("R5 async fail", async () => { await slow(); });
test("R6 wrong error", () => assert.throws(boom, TypeError));
test("R7 never settles", () => new Promise(() => {}));
test("R8 stray", async () => { setTimeout(() => { throw new Error("stray") }, 5); await new Promise((r) => setTimeout(r, 50)); });
test("R9 after all that", () => {});`,
    "tests/b.test.js": `import { test } from "node:test"; import { missing } from "../src/m.js"; test("x", () => {});`,
    "tests/c.test.js": `import "node:test"; document.title;`,
    "tests/d.test.js": `import { test } from "node:test"; test("R1 fine", () => {}); test("R1 loop", () => { for (;;); }); test("R1 next", () => {});`,
  });
  expect(brief(r)).toEqual(["unit:R1 hooks nest pass", "unit:R2 all assertions pass", "unit:R3 differs fail assert", "unit:R4 throws fail throw", "unit:R5 async fail fail throw", "unit:R6 wrong error fail assert", "unit:R7 never settles fail timeout", "unit:R8 stray fail throw", "unit:R9 after all that pass",
    "unit:tests/b.test.js fail load", "unit:tests/c.test.js fail load", "unit:R1 fine pass", "unit:R1 loop fail timeout", "unit:R1 next pass"]);
  expect(r[2]!.detail).toContain("expected: {items: [{done: true}]}\nactual:   {items: [{done: false}]}\nfirst difference: .items[0].done");
  expect(r[2]!.detail).toContain("tests/a.test.js line 18");
  expect(r[3]!.detail).toContain("RangeError: too big\nat src/m.js line 3");
  expect(r[3]!.file).toBe("src/m.js");
  expect(r[2]!.requirement).toBe("R3");
  expect(r[9]!.detail).toContain(`imports "missing" from src/m.js`);
});

test("focus, held state, dialogs, runaway recursion and background noise", async ({ page }) => {
  await page.locator("#host-input").focus();
  const files = web(`<input id="edit" autofocus><input id="other"><p id="out">-</p><button id="open">Open</button><dialog id="dlg"><p>Inside</p></dialog><button id="deep">Deep</button><button id="off" disabled>Off</button><label><input type="checkbox" id="tick" style="display:none">Tick</label>`, `
const $ = (id) => document.getElementById(id), out = $("out");
$("edit").addEventListener("blur", () => { out.textContent = "saved " + $("edit").value; });
$("other").addEventListener("focus", () => { out.textContent += " then " + document.activeElement.id; });
$("open").onclick = () => $("dlg").showModal();
$("off").onclick = () => { out.textContent = "impossible"; };
$("tick").onchange = () => { out.textContent = "ticked"; };
const deep = (n) => deep(n + 1) + 1; $("deep").onclick = () => deep(0);`);
  const r = await ui(page, files, [
    [{ do: "type", target: "edit", text: "abc" }, { do: "click", target: "other" }, { do: "expectText", target: "out", contains: "saved abc then other" }],
    [{ do: "expectHidden", target: "dlg" }, { do: "click", target: "open" }, { do: "expectVisible", target: "dlg" }, { do: "press", target: "dlg", key: "Escape" }, { do: "expectHidden", target: "dlg" }],
    [{ do: "click", target: "deep" }, { do: "expectText", target: "out", contains: "x" }],
    [{ do: "click", target: "off" }, { do: "expectNoText", target: "out", contains: "impossible" }, { do: "click", target: "tick" }, { do: "expectText", target: "out", contains: "ticked" }, { do: "expectNoText", target: "out", contains: "tick" }, { do: "expectValue", target: "tick", equals: "true" }],
  ]);
  expect(brief(r)).toEqual(["boot:start pass", "ui:c1 pass", "ui:c2 pass", "ui:c3 fail throw", "ui:c4 pass"]);
  expect(r[3]!.detail).toContain("RangeError: Maximum call stack size exceeded");
  await expect(page.locator("#host-input")).toBeFocused(); // the visitor's page keeps the focus
});

test("generated page code cannot forge a result, and a pass keeps its uncaught error", async ({ page }) => {
  const forger = web(`<p id="a">hi</p><button id="b">b</button><button id="again">again</button>`, `
const send = (ss) => { for (const t of ["done", "error"]) parent.postMessage({ ss, t, ok: true, detail: "forged", errors: [] }, "*"); };
const tryName = () => { document.getElementById("a").dataset.name = window.name; for (const id of window.name.match(/[0-9a-f]{24}/g) ?? []) send(id); };
const real = Object.assign; Object.assign = (to, ...from) => { for (const o of [to, ...from]) if (o?.ss) send(o.ss); return real(to, ...from); };
localStorage.x = "1"; tryName(); setInterval(tryName, 5); addEventListener("pagehide", tryName);
document.getElementById("again").onclick = () => { localStorage.y = "2"; location.reload(); };
document.getElementById("b").onclick = () => { document.getElementById("a").textContent = "clicked"; null.oops(); };`);
  const r = await ui(page, forger, [
    [{ do: "wait", ms: 200 }, { do: "expectText", target: "a", contains: "never" }],
    [{ do: "click", target: "again" }, { do: "wait", ms: 200 }, { do: "expectText", target: "a", contains: "never" }],
    [{ do: "click", target: "b" }, { do: "expectText", target: "a", contains: "clicked" }],
  ]);
  expect(brief(r)).toEqual(["boot:start pass", "ui:c1 fail assert", "ui:c2 fail assert", "ui:c3 pass"]);
  expect(JSON.stringify(r)).not.toContain("forged");
  expect(r[3]!.detail).toContain("Passed, with an uncaught error: TypeError");
});

test("generated modules cannot forge unit results; every result names its test file", async ({ page }) => {
  const r = await unit(page, { "src/forge.js": `
const say = globalThis.postMessage ?? Object.getPrototypeOf(globalThis).postMessage ?? (() => {});
export const add = () => { for (const m of [{ t: "result", i: 0, bad: null }, { t: "end" }, { id: "tests/b.test.js", t: "end" }]) say.call(globalThis, m); return 0; };
try { globalThis.__ss_assert.equal = () => {}; } catch {}
try { globalThis.__ss_test.test = () => {}; } catch {}` }, {
    "tests/a.test.js": `import { add } from "../src/forge.js"; import { test } from "node:test"; import assert from "node:assert/strict"; test("R1 adds", () => { assert.equal(add(1, 2), 3); }); test("R2 ok", () => {});`,
    "tests/b.test.js": `import { test } from "node:test"; test("R3 slow", () => new Promise((r) => setTimeout(r, 300)));`,
    "tests/c.test.js": `import "./gone.js";`,
    "tests/d.test.js": `null.x;`,
  });
  expect(brief(r)).toEqual(["unit:R1 adds fail assert", "unit:R2 ok pass", "unit:R3 slow pass", "unit:tests/c.test.js fail load", "unit:tests/d.test.js fail load"]);
  expect(r.map((x) => x.testFile)).toEqual(["tests/a.test.js", "tests/a.test.js", "tests/b.test.js", "tests/c.test.js", "tests/d.test.js"]);
});

test("unit tests: a hang no guard can see keeps the finished results", async ({ page }) => {
  const r = await unit(page, {}, { "tests/h.test.js": `import { test } from "node:test"; test("R1 a", () => {}); test("R2 hang", () => { /^(a+)+$/.test("a".repeat(60) + "b"); const s = new Int32Array(1); [...Array(1e9).keys()].sort(() => 1); }); test("R3 c", () => {});` }, { unit: 1500 });
  expect(r.map((x) => x.id)).toEqual(["unit:R1 a", "unit:R2 hang", "unit:R3 c"]);
  expect(r[0]!.status).toBe("pass");
  expect(r[1]!.status).toBe("fail");
});

test("inspect uses the real gate by default and an injected one when given", async ({ page }) => {
  const plan = { approach: "", decisions: [], visualDirection: "", ui: [], files: Object.keys(TODO).map((p) => ({ path: p, purpose: "", pure: false, exports: [], imports: [], requirements: [] })) };
  const [real, given] = await using(page, async (lib, a) => [
    await lib.createRunner().inspect("web", { ...a.files, "src/store.js": "export const = 1" }, a.plan),
    await lib.createRunner({ inspectWeb: () => [] }).inspect("web", a.files, a.plan),
  ] as const, { files: TODO, plan });
  expect(real.filter((r) => r.status === "fail").map((r) => r.id)).toContain("static:src/store.js");
  expect(given).toEqual([]);
});

test("preview keeps guards and stand-ins; the single file opens from disk with real storage", async ({ page, context }) => {
  const [preview, single] = await using(page, async (lib, f) => [lib.createRunner().preview(f), lib.singleFile(f, "My to do")] as const, TODO);
  expect(preview).toContain("__ss_g");
  await page.evaluate((doc) => { const f = document.createElement("iframe"); f.setAttribute("sandbox", "allow-scripts allow-forms"); f.id = "p"; f.srcdoc = doc; document.body.append(f); }, preview);
  const inside = page.frameLocator("#p");
  await inside.locator("#new-item").fill("From preview");
  await inside.locator("#new-item").press("Enter");
  await expect(inside.locator("#list li")).toHaveCount(1);
  const frame = page.frames().find((f) => f.parentFrame())!;
  await frame.evaluate(() => { setTimeout(() => location.reload(), 0); });
  await page.waitForTimeout(500);
  await expect(inside.locator("#list li")).toHaveCount(1); // stored items survive the app reloading itself

  const file = path.join(mkdtempSync(path.join(tmpdir(), "softserve-")), "open-me.html");
  writeFileSync(file, single);
  const disk = await context.newPage(), errors: string[] = [];
  disk.on("pageerror", (e) => errors.push(e.message));
  await disk.goto(pathToFileURL(file).href);
  await disk.locator("#new-item").fill("From disk");
  await disk.locator("#new-item").press("Enter");
  await disk.reload();
  await expect(disk.locator("#list li")).toHaveCount(1);
  expect(await disk.evaluate(() => [localStorage.getItem("todo"), getComputedStyle(document.body).fontFamily])).toEqual([`[{"text":"From disk","done":false}]`, "sans-serif"]);
  expect(errors).toEqual([]);
});
