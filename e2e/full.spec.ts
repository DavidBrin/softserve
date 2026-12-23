import { expect, test, type Page, type Route } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import tea from "./fixtures/tea.json" with { type: "json" };

/** Whole builds through the real page, engine, gates and runner. Only Gemini is replayed, from a real run. */
const blocks = (files: Record<string, string>) => Object.entries(files).map(([p, t]) => `=== FILE: ${p} ===\n${t}\n=== END FILE ===`).join("\n");
const files = tea.files as Record<string, string>;
function answer(role: string, payload: { write?: string[] }): string {
  switch (role) {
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
