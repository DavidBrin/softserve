// Drives real builds through the page: node scripts/live.mjs <baseUrl> <outDir> <name...>
// Uses the shared daily Gemini quota. Saves the run state, the zip and screenshots for each request.
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const REQUESTS = {
  tea: "A page that times my tea. I pick green, black or herbal, it counts down, and it tells me when to take the bag out. I want to be able to pause and start over.",
  habits: "A habit tracker. I add habits by name, tick them off for today, see my current streak for each one, and delete habits I gave up on. It should remember everything when I close the page.",
  csv: "A Python command that reads a CSV file and prints, for each numeric column, the count, minimum, maximum and average. Add an option to only show certain columns. Tell me clearly if the file is missing or a column doesn't exist.",
  snake: "A snake game for the keyboard with a score, a high score that is remembered, and a pause key. It gets a bit faster every five apples.",
  recipe: "Recipe scaler: paste an ingredient list like '1 1/2 cups flour', choose how many servings I have and want, and see the scaled amounts as friendly fractions.",
  notes: "A Python notes tool for the terminal: add a note with tags, list notes, search by word or tag, and delete by number. Notes are kept in a JSON file.",
};
const [base, out, ...names] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const latest = (page) => page.evaluate(() => new Promise((resolve) => {
  indexedDB.databases().then(async (dbs) => {
    for (const { name } of dbs) {
      const db = await new Promise((r) => { const q = indexedDB.open(name); q.onsuccess = () => r(q.result); });
      for (const s of db.objectStoreNames) {
        const all = await new Promise((r) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => r(q.result); });
        const run = all.find((x) => x?.spec !== undefined || x?.request); if (run) return resolve(run);
      }
    }
    resolve(null);
  });
}));
await Promise.all((names.length ? names : Object.keys(REQUESTS)).map(async (name) => {
  const t0 = Date.now(), dir = path.join(out, name); fs.mkdirSync(dir, { recursive: true });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  let run = null;
  try {
    await page.goto(base);
    await page.getByRole("textbox").first().fill(REQUESTS[name] ?? name);
    await page.getByRole("button", { name: "Send" }).click();
    while (Date.now() - t0 < 540_000) {
      await page.waitForTimeout(1500);
      const go = page.getByRole("button", { name: "Build it" });
      if (await go.isVisible().catch(() => false)) await go.click();
      run = await latest(page);
      if (run && ["done", "failed", "stopped"].includes(run.status)) break;
      if (run?.status === "paused" && !run.retryAt) break;
    }
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(dir, "page.png"), fullPage: true });
    const frame = page.locator("iframe[title$=preview]");
    if (await frame.count()) await frame.screenshot({ path: path.join(dir, "preview.png") });
  } catch (e) { errors.push(String(e)); }
  fs.writeFileSync(path.join(dir, "run.json"), JSON.stringify(run, null, 1));
  for (const [p, text] of Object.entries(run?.output ?? run?.files ?? {})) {
    const f = path.join(dir, "folder", p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text);
  }
  const bad = (run?.results ?? []).filter((r) => r.status !== "pass");
  console.log(`\n## ${name}: ${run?.status} at ${run?.stage} in ${Math.round((Date.now() - t0) / 1000)} s, ${run?.calls.length} calls, ${run?.repairRounds} repairs, ended ${run?.endedEarly}, pause ${run?.pauseReason} ${run?.error ?? ""}`);
  console.log(`checks: ${(run?.results.length ?? 0) - bad.length}/${run?.results.length} pass, ${run?.excluded.length} excluded, ${run?.findings.length} findings`);
  console.log(run?.calls.map((c) => `${c.role}:${c.model.replace("gemini-", "")}:${Math.round(c.ms / 1000)}s`).join(" "));
  for (const b of bad) console.log(`  ${b.status} ${b.id} ${b.detail.slice(0, 260).replace(/\n/g, " ")}`);
  for (const e of run?.log ?? []) if (e.kind === "gate-fail" || /exclu|disput|hollow|roll/i.test(e.text)) console.log(`  log ${e.stage}: ${e.text.slice(0, 260)}`);
  if (errors.length) console.log("  page errors:", errors);
}));
await browser.close();
