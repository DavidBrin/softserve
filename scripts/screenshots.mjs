// Takes the README pictures: node scripts/screenshots.mjs <baseUrl>
// The page is real. The model's answers are replayed from a recorded run (e2e/fixtures/tea.json), so it uses no Gemini calls.
import { chromium } from "@playwright/test";
import fs from "node:fs";

const base = process.argv[2] ?? "http://localhost:3400", out = "docs/screenshots";
const tea = JSON.parse(fs.readFileSync("e2e/fixtures/tea.json", "utf8"));
const blocks = (files) => Object.entries(files).map(([p, t]) => `=== FILE: ${p} ===\n${t}\n=== END FILE ===`).join("\n");
const answer = {
  spec: () => JSON.stringify(tea.spec), plan: () => JSON.stringify(tea.plan),
  tests: () => `=== CHECKS ===\n${JSON.stringify({ ui: tea.tests.ui, cli: [] })}\n=== END CHECKS ===\n${blocks(tea.tests.files)}`,
  build: (p) => blocks(Object.fromEntries(p.write.map((f) => [f, tea.files[f]]))), review: () => `{"findings":[]}`,
};
const event = (type, data) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
async function shoot(prefix, viewport) {
  const page = await (await browser.newContext({ viewport, deviceScaleFactor: 2 })).newPage();
  let release; const held = new Promise((r) => { release = r; });
  await page.route("**/api/step", async (route) => {
    const { role, payload } = route.request().postDataJSON();
    if (role === "build") await held;
    await route.fulfill({ contentType: "text/event-stream", body: event("model", { model: "gemini-3.8-flash" }) + event("text", { delta: answer[role](payload) }) + event("done", { truncated: false, usage: { model: "gemini-3.8-flash", inputTokens: 1, outputTokens: 1, ms: 1 } }) });
  });
  const shot = (name) => page.screenshot({ path: `${out}/${prefix}${name}.png`, animations: "disabled" });
  await page.goto(base); await shot("home");
  await page.getByLabel("What should it do?").fill(tea.request);
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByText("Step 4 of 7").first().waitFor(); await page.waitForTimeout(1500); await shot("building");
  release();
  await page.getByRole("heading", { name: /requirements? passed/ }).waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1500); await shot("result");
  await page.getByRole("tab", { name: "Report" }).click(); await page.waitForTimeout(300); await shot("report");
}
await Promise.all([shoot("", { width: 1280, height: 860 }), shoot("phone-", { width: 390, height: 844 })]);
await browser.close();
