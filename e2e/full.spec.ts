import { expect, test, type Page, type Route } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import tea from "./fixtures/tea.json" with { type: "json" };

/** Whole builds through the real page, engine, gates and runner. Only Gemini is replayed, from a real run. */
const blocks = (files: Record<string, string>) => Object.entries(files).map(([p, t]) => `=== FILE: ${p} ===\n${t}\n=== END FILE ===`).join("\n");
const files = tea.files as Record<string, string>;
/** "Say how many cups": one new pure file, one new element, three small edits. */
const CUPS = "Count the cups I have finished with a plus button";
const planned = (p: string) => (tea.plan.files as { path: string; imports: { from: string; names: string[] }[]; requirements: string[] }[]).find((f) => f.path === p)!;
const cups = { path: "src/cups.js", purpose: "Counts cups", pure: true, exports: [{ name: "addCup", kind: "function", signature: "addCup(n) -> number", behaviour: "One more than n." }], imports: [], requirements: ["R6"] };
const CHANGE = {
  cannot: "", summary: "A plus button counts the cups you have finished.", about: "",
  requirements: [{ id: "R6", statement: "The page must count finished cups.", given: "no cups yet", when: "the plus button is pressed twice", then: "the count shows 2", quote: "Count the cups I have finished", assumption: null }],
  removedRequirements: [], edgeCases: tea.spec.edgeCases, nonGoals: tea.spec.nonGoals, visualDirection: "",
  ui: [{ id: "add-cup", role: "button", purpose: "adds one cup" }, { id: "cup-count", role: "status", purpose: "the number of cups, starts at 0" }], removedUi: [], removedFiles: [],
  files: [cups, planned("index.html"), { ...planned("src/main.js"), imports: [...planned("src/main.js").imports, { from: "src/cups.js", names: ["addCup"] }] }],
};
const swap = (p: string, a: string, b: string) => `=== EDIT: ${p} ===\n<<<<<<< SEARCH\n${a}\n=======\n${b}\n>>>>>>> REPLACE\n=== END EDIT ===`;
const EDIT = [
  blocks({ "src/cups.js": "export function addCup(n) {\n  return n + 1;\n}" }),
  swap("index.html", '    <div class="controls">', '    <p><button type="button" id="add-cup">+</button> <span id="cup-count" role="status">0</span> cups</p>\n\n    <div class="controls">'),
  swap("src/main.js", "let intervalId = null;", "let intervalId = null;\nlet cupsDone = 0;\ndocument.getElementById('add-cup').addEventListener('click', () => {\n  cupsDone = addCup(cupsDone);\n  document.getElementById('cup-count').textContent = String(cupsDone);\n});"),
  swap("src/main.js", "const RING_RADIUS = 108;", "import { addCup } from './cups.js';\n\nconst RING_RADIUS = 108;"),
].join("\n");
const CUP_TESTS = `=== CHECKS ===\n${JSON.stringify({ ui: [{ name: "plus counts cups", requirement: "R6", steps: [{ do: "click", target: "add-cup" }, { do: "click", target: "add-cup" }, { do: "expectText", target: "cup-count", contains: "2" }] }], cli: [] })}\n=== END CHECKS ===\n`
  + blocks({ "tests/cups.test.js": 'import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { addCup } from "../src/cups.js";\ntest("R6 adds one", () => { assert.equal(addCup(1), 2); });' });

function answer(role: string, payload: { write?: string[]; only?: string[] }): string {
  if (role === "tests" && payload.only) return CUP_TESTS;
  switch (role) {
    case "change": return JSON.stringify(CHANGE);
    case "edit": return EDIT;
    case "spec": return JSON.stringify(tea.spec);
    case "plan": return JSON.stringify(tea.plan);
    case "tests": return `=== CHECKS ===\n${JSON.stringify({ ui: tea.tests.ui, cli: [] })}\n=== END CHECKS ===\n${blocks(tea.tests.files as Record<string, string>)}`;
    case "build": return blocks(Object.fromEntries(payload.write!.map((p) => [p, files[p]!])));
    case "review": return `{"findings":[]}`;
    default: return "";
  }
}
const event = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
async function replay(page: Page, hold?: (role: string) => Promise<void> | void) {
  const roles: string[] = [];
  await page.route("**/api/step", async (route: Route) => {
    const { role, payload } = route.request().postDataJSON();
    roles.push(role);
    await hold?.(role);
    const text = answer(role, payload);
    await route.fulfill({
      contentType: "text/event-stream",
      body: event("model", { model: "replay" }) + event("text", { delta: text.slice(0, 40) }) + event("text", { delta: text.slice(40) })
        + event("done", { truncated: false, usage: { model: "replay", inputTokens: 1, outputTokens: 1, ms: 1 } }),
    }).catch(() => {});
  });
  return roles;
}
async function send(page: Page) {
  await page.goto("/");
  await page.getByRole("textbox").fill(tea.request);
  await page.getByRole("button", { name: "Send" }).click();
}
const passed = (page: Page) => expect(page.getByRole("heading", { name: /requirements? passed/ })).toBeVisible({ timeout: 40_000 });

test("a request becomes a working preview and a folder whose own tests pass", async ({ page }, info) => {
  const roles = await replay(page);
  await send(page);
  await passed(page);
  expect(roles).toEqual(["spec", "plan", "tests", "build", "review"]);
  await expect(page.frameLocator("iframe[title$=preview]").getByRole("button", { name: "Start", exact: true })).toBeVisible();

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /^Download/ }).click()]);
  const dir = info.outputPath("folder"), zip = info.outputPath("out.zip");
  await download.saveAs(zip);
  execFileSync("unzip", ["-q", zip, "-d", dir]);
  const root = path.join(dir, tea.spec.slug);
  expect(fs.readdirSync(root).sort()).toEqual(["README.md", "REPORT.md", "SPEC.md", "index.html", "open-me.html", "package.json", "src", "styles.css", "tests"]);
  execFileSync("node", ["--test"], { cwd: root });
  await page.goto(`file://${path.join(root, "open-me.html")}`);
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeVisible();
});

test("closing the page mid-build keeps the finished steps", async ({ page }) => {
  let stuck = true;
  const roles = await replay(page, (role) => (role === "tests" && stuck ? new Promise<void>(() => {}) : undefined));
  await send(page);
  await expect.poll(() => roles.at(-1)).toBe("tests");
  stuck = false;
  await page.reload();
  await expect(page.getByRole("heading", { name: "You have an unfinished build" })).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await passed(page);
  expect(roles).toEqual(["spec", "plan", "tests", "tests", "build", "review"]);
});

test("a second tab cannot run the same build", async ({ page, context }) => {
  const roles = await replay(page, (role) => (role === "tests" ? new Promise<void>(() => {}) : undefined));
  await send(page);
  await expect.poll(() => roles.at(-1)).toBe("tests");
  const other = await context.newPage();
  await other.goto("/");
  await other.getByRole("button", { name: "Continue" }).click();
  await expect(other.getByRole("heading", { name: "This build is running in another tab" })).toBeVisible();
});

test("a change edits the finished folder, keeps the old checks, and can be undone", async ({ page }, info) => {
  const roles = await replay(page);
  await send(page);
  await passed(page);
  roles.length = 0;
  await page.getByLabel("What should change?").fill(CUPS);
  await page.getByRole("button", { name: "Change it" }).click();
  await expect(page.getByRole("heading", { name: "6 of 6 requirements passed their checks." })).toBeFocused({ timeout: 40_000 });
  expect(roles).toEqual(["change", "tests", "edit", "review"]);
  await expect(page.getByLabel("Change 1")).toContainText(CUPS);
  const preview = page.frameLocator("iframe[title$=preview]");
  await preview.getByRole("button", { name: "+" }).click();
  await expect(preview.locator("#cup-count")).toHaveText("1");
  await expect(preview.getByRole("button", { name: "Start", exact: true })).toBeVisible();

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /^Download/ }).click()]);
  const dir = info.outputPath("folder"), zip = info.outputPath("out.zip");
  await download.saveAs(zip);
  execFileSync("unzip", ["-q", zip, "-d", dir]);
  const root = path.join(dir, tea.spec.slug);
  expect(fs.readdirSync(path.join(root, "src")).sort()).toEqual(["cups.js", "main.js", "timer.js"]);
  expect(fs.readdirSync(path.join(root, "tests")).sort()).toEqual(["cups.test.js", "timer.test.js"]);
  expect(fs.readFileSync(path.join(root, "styles.css"), "utf8").trim()).toBe(files["styles.css"]!.trim());
  execFileSync("node", ["--test"], { cwd: root });

  await page.reload(); // the version before is stored with the change
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Undo this change" }).click();
  await expect(page.getByRole("heading", { name: "5 of 5 requirements passed their checks." })).toBeVisible();
  await expect(page.getByLabel("What should change?")).toHaveValue(CUPS);
  await expect(preview.locator("#cup-count")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "5 of 5 requirements passed their checks." })).toBeVisible();
});

test("closing the page during a change keeps it, and the way back", async ({ page }) => {
  let stuck = true;
  const roles = await replay(page, (role) => (role === "edit" && stuck ? new Promise<void>(() => {}) : undefined));
  await send(page);
  await passed(page);
  await page.getByLabel("What should change?").fill(CUPS);
  await page.getByLabel("What should change?").press("Enter");
  await expect.poll(() => roles.at(-1)).toBe("edit");
  stuck = false;
  await page.reload();
  await expect(page.getByRole("heading", { name: "You have an unfinished change" })).toBeVisible();
  await page.getByRole("button", { name: "Back to the last version" }).click();
  await expect(page.getByRole("heading", { name: "5 of 5 requirements passed their checks." })).toBeVisible();
  await page.getByRole("button", { name: "Change it" }).click();
  await expect(page.getByRole("heading", { name: "6 of 6 requirements passed their checks." })).toBeVisible({ timeout: 40_000 });
});
