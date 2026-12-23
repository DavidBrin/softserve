import { expect, test, type Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { readFile } from "node:fs/promises";

const open = (page: Page, state: string, speed = 1) => page.goto(`/dev/ui?bare&state=${state}&speed=${speed}`);
const box = (page: Page) => page.getByLabel("What should it do?");
const announced = (page: Page) => page.locator("p.sr[role=status]");
const attach = (page: Page, name: string, body: string | Buffer) => page.getByTestId("file").setInputFiles({ name, mimeType: "", buffer: Buffer.from(body) });
const drag = (page: Page, type: string, name = "notes.md", text = "A page with a clock") => page.evaluate(([t, n, x]) => {
  const data = new DataTransfer();
  data.items.add(new File([x!], n!));
  const e = new DragEvent(t!, { bubbles: true, cancelable: true, dataTransfer: data });
  document.body.dispatchEvent(e);
  return e.defaultPrevented;
}, [type, name, text]);

test.describe("first screen", () => {
  test("home page says what to type and what comes out", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 2 })).toHaveText("Describe a small program and get the code in a folder");
    await expect(box(page)).toBeVisible();
    await expect(page.getByText("Google may read and train on what you send. Leave out anything private.")).toBeVisible();
    await expect(page.locator(".examples button")).toHaveCount(3);
    await expect(page.locator(".swirl")).toHaveAttribute("data-state", "idle");
  });

  test("an example fills the box, stays editable, and the box grows", async ({ page }) => {
    await open(page, "empty");
    await box(page).fill("one line");
    const before = (await box(page).boundingBox())!.height;
    await page.getByRole("button", { name: "Track habits" }).click();
    await expect(box(page)).toHaveValue(/habit tracker/);
    await expect(box(page)).toBeFocused();
    await box(page).fill("line\n".repeat(9));
    expect((await box(page).boundingBox())!.height).toBeGreaterThan(before + 40);
  });

  test("Enter sends, Shift+Enter adds a line, composing never sends", async ({ page }) => {
    await open(page, "empty");
    await box(page).fill("A page that counts sheep");
    await box(page).press("Shift+Enter");
    await expect(box(page)).toHaveValue("A page that counts sheep\n");
    await box(page).evaluate((el) => {
      el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing: true }));
    });
    await expect(box(page)).toBeVisible();
    await box(page).press("Enter");
    await expect(page.getByLabel("Your request")).toContainText("counts sheep");
    await expect(announced(page)).toHaveText("Step 1 of 7. Write the spec.");
  });

  test("an empty or short request says what to do and keeps the text", async ({ page }) => {
    await open(page, "empty");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.locator("#request-error")).toHaveText(/Say what you would like built/);
    await expect(box(page)).toBeFocused();
    await expect(box(page)).toHaveAttribute("aria-invalid", "true");
    await box(page).fill("a clock");
    await box(page).press("Enter");
    await expect(page.locator("#request-error")).toContainText("only 7 characters");
    await expect(box(page)).toHaveValue("a clock");
  });
});

test.describe("attachments", () => {
  test("each bad file gets its own message and the text stays", async ({ page }) => {
    await open(page, "empty");
    await box(page).fill("Build what the file says");
    const error = page.locator("#request-error");
    await attach(page, "photo.png", "x");
    await expect(error).toContainText("photo.png\" is not a supported type");
    await expect(announced(page)).toContainText("photo.png");
    await attach(page, "blank.txt", "");
    await expect(error).toContainText("blank.txt\" is empty");
    await attach(page, "fake.txt", Buffer.from([65, 0, 66]));
    await expect(error).toContainText("not a plain text file");
    await attach(page, "big.csv", Buffer.alloc(201 * 1024, 65));
    await expect(error).toContainText("big.csv is 201 KB");
    await attach(page, "long.txt", "word ".repeat(4797));
    await expect(error).toBeHidden();
    await expect(page.locator(".count")).toContainText("of 24,000 characters used");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(error).toContainText("The limit is 24,000");
    await expect(box(page)).toHaveValue("Build what the file says");
  });

  test("a good file becomes a chip that can be removed and is sent", async ({ page }) => {
    await open(page, "empty");
    await attach(page, "spec.md", "# A page with a clock");
    await expect(page.locator(".chip")).toContainText("spec.md");
    await page.getByRole("button", { name: "Remove spec.md" }).click();
    await expect(page.locator(".chip")).toHaveCount(0);
    await attach(page, "spec.md", "# A page with a clock");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByLabel("Your request")).toContainText("spec.md");
  });

  test("a file can be dropped anywhere or pasted", async ({ page }) => {
    await open(page, "empty");
    await expect(box(page)).toBeEditable();
    expect(await drag(page, "dragover")).toBe(true);
    await expect(page.getByText("Drop the file to attach it")).toBeVisible();
    expect(await drag(page, "drop")).toBe(true);
    await expect(page.locator(".chip")).toContainText("notes.md");
    await expect(page.getByText("Drop the file to attach it")).toBeHidden();
    await box(page).evaluate((el) => {
      const data = new DataTransfer();
      data.items.add(new File(["pasted text here"], "pasted.txt"));
      const e = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(e, "clipboardData", { value: data });
      el.dispatchEvent(e);
    });
    await expect(page.locator(".chip")).toContainText("pasted.txt");
  });

  test("a file dropped during a build does not replace the page", async ({ page }) => {
    await open(page, "build");
    await expect(page.getByRole("heading", { name: "Building" })).toBeVisible();
    expect(await drag(page, "drop")).toBe(true);
    await expect(announced(page)).toContainText("That file was not used");
  });
});

test.describe("questions", () => {
  test("defaults are picked, focus moves there, and an empty other answer is caught", async ({ page }) => {
    await open(page, "questions", 0.1);
    await expect(page.getByRole("heading", { name: "2 questions before I build" })).toBeFocused();
    await expect(announced(page)).toHaveText("There are questions to answer before the build starts.");
    await expect(page.getByRole("radio", { name: "On the total as typed" })).toBeChecked();
    const first = page.getByRole("group", { name: /tip be worked out/ });
    await first.getByRole("radio", { name: "Something else" }).check();
    await page.getByRole("button", { name: "Build it" }).click();
    await expect(page.getByText("Type your answer, or pick one of the options above.")).toBeVisible();
    await expect(first.getByRole("textbox")).toBeFocused();
    await first.getByRole("textbox").fill("Leave tax out");
    await first.getByRole("textbox").press("Enter");
    await expect(page.locator(".spec")).toContainText("Leave tax out");
    await expect(page.locator(".spec")).toContainText("Round everyone up (default)");
    await expect(announced(page)).toHaveText("Step 2 of 7. Plan the files.");
  });
});

test.describe("building", () => {
  test("a whole build runs by keyboard to a downloaded folder", async ({ page }) => {
    await open(page, "live", 25);
    await box(page).fill("A page that splits a bill between friends");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "2 questions before I build" })).toBeFocused();
    await page.getByRole("button", { name: "Build it" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "8 of 8 requirements passed their checks." })).toBeFocused();
    await expect(announced(page)).toHaveText("Finished. 8 of 8 requirements passed their checks.");
    await expect(page.locator(".swirl")).toHaveAttribute("data-state", "done");
    const waiting = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download bill-splitter.zip" }).press("Enter");
    const file = await waiting;
    expect(file.suggestedFilename()).toBe("bill-splitter.zip");
    expect(Object.keys(unzipSync(await readFile(await file.path())))).toContain("bill-splitter/src/main.js");
    await page.getByRole("button", { name: "Start a new request" }).click();
    await expect(box(page)).toBeFocused();
    await expect(box(page)).toHaveValue("");
  });

  for (const [state, step, doing] of [
    ["spec", "Step 1 of 7", "Turning your request into requirements"], ["plan", "Step 2 of 7", "Choosing the files"],
    ["tests", "Step 3 of 7", "Writing checks from the spec"], ["build", "Step 4 of 7", "Writing src/main.js"],
    ["verify", "Step 5 of 7", "Running the checks"], ["repair", "Step 5 of 7", "Fixing src/main.js"],
    ["review", "Step 6 of 7", "Reading the finished code"], ["package", "Step 7 of 7", "Putting the folder together"],
  ] as const) {
    test(`${state} shows its step, its work and one more layer`, async ({ page }) => {
      await open(page, state);
      await expect(page.locator(".step")).toContainText(step);
      await expect(page.locator(".doing")).toContainText(doing);
      await expect(page.locator(".time")).toHaveText(/\d+ s/);
      await expect(page.locator(".swirl")).toHaveAttribute("data-layers", String(Number(step[5]) - 1));
      await expect(page.locator(".swirl")).toHaveAttribute("data-state", "pouring");
      await expect(page.locator(".log")).not.toHaveAttribute("open", "");
    });
  }

  test("new text does not pull a reader back down, and nothing moves around it", async ({ page }) => {
    await open(page, "live", 2);
    await box(page).fill("A Python tool that totals expenses");
    await page.keyboard.press("Enter");
    const pane = page.getByRole("region", { name: "What is being written" });
    await expect.poll(async () => page.locator(".step").textContent(), { timeout: 20_000 }).toContain("Step 4");
    await expect.poll(() => pane.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(80);
    const height = (await pane.boundingBox())!.height;
    await pane.evaluate((el) => { el.scrollTop = 10; });
    await expect(page.getByRole("button", { name: "Show the latest" })).toBeVisible();
    const size = await pane.evaluate((el) => el.scrollHeight);
    await expect.poll(() => pane.evaluate((el) => el.scrollHeight)).toBeGreaterThan(size);
    expect(await pane.evaluate((el) => el.scrollTop)).toBe(10);
    expect((await pane.boundingBox())!.height).toBe(height);
    await page.getByRole("button", { name: "Show the latest" }).click();
    expect(await pane.evaluate((el) => el.scrollTop)).toBeGreaterThan(10);
  });
});

const rows: [state: string, title: string, body: RegExp, actions: string[]][] = [
  ["busy", "Gemini is busy", /Retrying in \d+ s/, ["Retry now", "Stop"]],
  ["busy-stuck", "Gemini is busy", /did not recover/, ["Retry now", "Stop"]],
  ["rate", "Too many requests in a short time", /Retrying in \d+ s/, ["Retry now", "Stop"]],
  ["network", "The connection dropped", /Retrying in \d+ s/, ["Retry now", "Stop"]],
  ["server", "The softserve server did not answer properly", /Retrying in \d+ s/, ["Retry now", "Stop"]],
  ["quota", "Today's free allowance is used up", /resets at \d+:\d+/, ["Download what exists", "Start over"]],
  ["quota-early", "Today's free allowance is used up", /resets at/, ["Start over"]],
  ["region", "Google's free tier is not available where you are", /cannot build/, []],
  ["blocked", "Gemini declined this request", /Reword/, ["Edit request"]],
  ["blocked-late", "Gemini declined this request", /Reword/, ["Edit request", "Download what exists"]],
  ["input", "There is a problem with this request", /26,410 characters/, ["Edit request"]],
  ["stopped", "You stopped this build", /Continue picks up/, ["Continue", "Download what exists", "Start over"]],
  ["stopped-early", "You stopped this build", /Continue picks up/, ["Continue", "Start over"]],
  ["failed", "This could not be turned into a workable plan", /fewer than 3 requirements/, ["Edit request", "Try again"]],
  ["failed-late", "This build failed", /no result can be trusted/, ["Edit request", "Try again", "Download what exists"]],
  ["reopened", "You have an unfinished build", /saved in this browser/, ["Continue", "Start over"]],
];
test.describe("situations", () => {
  for (const [state, title, body, actions] of rows) {
    test(`${state} says what happened and offers the right actions`, async ({ page }) => {
      await open(page, state, 0.1);
      const notice = page.locator(".notice");
      await expect(notice.getByRole("heading")).toHaveText(title);
      await expect(notice).toContainText(body);
      await expect(notice.getByRole("button")).toHaveText(actions);
      await expect(announced(page)).toContainText(title);
      await expect(page.getByLabel("Your request")).toContainText("splits a restaurant bill");
      await expect(page.locator(".swirl")).toHaveAttribute("data-state", "halted");
    });
  }

  test("call limit gives the best version, with an unfinished cone", async ({ page }) => {
    await open(page, "calls");
    await expect(page.getByText("The build stopped at its limit of 24 model calls. This is the best version it reached.")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Download/ })).toBeVisible();
    await expect(page.locator(".swirl")).toHaveAttribute("data-state", "cut-short");
  });

  test("storage failure is said and building still works", async ({ page }) => {
    await open(page, "storage", 0.1);
    await expect(page.getByText(/^Progress cannot be saved in this browser\. Keep/)).toBeVisible();
    await expect(page.locator("[data-situation=storage] button")).toHaveCount(0);
    await box(page).fill("A page that counts sheep");
    await page.keyboard.press("Enter");
    await expect(page.locator(".step")).toContainText("Step 1 of 7");
  });

  test("a busy step retries by itself, and Retry now does it sooner", async ({ page }) => {
    await page.clock.install();
    await open(page, "busy", 0.1);
    await expect(page.locator(".retry-in")).toHaveText("Retrying in 15 s.");
    await page.clock.runFor(16_000);
    await expect(page.locator(".swirl")).toHaveAttribute("data-state", "pouring");
    await open(page, "network", 0.1);
    await page.getByRole("button", { name: "Retry now" }).click();
    await expect(page.locator(".swirl")).toHaveAttribute("data-state", "pouring");
  });

  test("Stop, then Continue, keeps the step and the keyboard", async ({ page }) => {
    await open(page, "build", 0.1);
    await page.getByRole("button", { name: "Stop" }).press("Enter");
    await expect(page.getByRole("heading", { name: "You stopped this build" })).toBeFocused();
    await page.getByRole("button", { name: "Continue" }).press("Enter");
    await expect(page.locator(".step")).toContainText("Step 4 of 7");
    await expect(page.locator("main")).toBeFocused();
  });

  test("Edit request brings the text back, Start over does not", async ({ page }) => {
    await open(page, "blocked");
    await page.getByRole("button", { name: "Edit request" }).click();
    await expect(box(page)).toHaveValue(/splits a restaurant bill/);
    await expect(box(page)).toBeFocused();
    await open(page, "reopened");
    await page.getByRole("button", { name: "Start over" }).click();
    await expect(box(page)).toHaveValue("");
  });

  test("Continue says so when another tab has the build", async ({ page }) => {
    await open(page, "elsewhere", 0.1);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.locator(".notice").getByRole("heading")).toHaveText("This build is running in another tab");
    await expect(announced(page)).toContainText("another tab");
  });

  test("the report shows remarks on passes and what became of review findings", async ({ page }) => {
    await open(page, "remarks");
    await expect(page.locator(".verdict")).toContainText("The review found a serious problem that is still there.");
    await page.getByRole("tab", { name: "Report" }).click();
    const report = page.locator(".report");
    await expect(report).toContainText("An uncaught error came with it: storage is full");
    await expect(report).toContainText("Changed after the review, and not reviewed again: Commas were read as decimals.");
    await expect(report).toContainText("2 findings could not be matched to the code and were dropped.");
  });

  test("Continue on a reopened build picks up its step", async ({ page }) => {
    await open(page, "reopened", 0.1);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.locator(".step")).toContainText("Step 4 of 7");
    await expect(page.locator(".swirl")).toHaveAttribute("data-state", "pouring");
  });

  test("Download what exists packages and downloads", async ({ page }) => {
    await open(page, "stopped");
    const waiting = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download what exists" }).click();
    expect((await waiting).suggestedFilename()).toBe("bill-splitter.zip");
    await expect(page.getByRole("tab", { name: "Preview" })).toBeVisible();
  });

  test("Try again restarts a failed build", async ({ page }) => {
    await open(page, "failed", 0.1);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.locator(".swirl")).toHaveAttribute("data-state", "pouring");
  });

  test("a region refusal is not a dead end after a reload", async ({ page }) => {
    await open(page, "reopened-region");
    await expect(box(page)).toHaveValue(/splits a restaurant bill/);
  });

  test("a finished build is shown again after a reload, without moving focus", async ({ page }) => {
    await open(page, "reopened-done");
    await expect(page.getByRole("button", { name: "Download bill-splitter.zip" })).toBeEnabled();
    await expect(page.locator("#verdict")).not.toBeFocused();
  });
});

test.describe("result", () => {
  test("tabs follow the arrow keys", async ({ page }) => {
    await open(page, "partial");
    await expect(page.getByRole("heading", { name: "6 of 8 requirements passed their checks." })).toBeFocused();
    await expect(page.getByText("1 failed and 1 was not checked.")).toBeVisible();
    const tab = (name: string) => page.getByRole("tab", { name });
    await tab("Preview").focus();
    await page.keyboard.press("ArrowRight");
    await expect(tab("Code")).toBeFocused();
    await expect(tab("Code")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel", { name: "Code" })).toBeVisible();
    await page.keyboard.press("End");
    await expect(tab("Report")).toBeFocused();
    const report = page.getByRole("tabpanel", { name: "Report" });
    for (const word of ["Passed", "Failed", "Not checked"]) await expect(report.locator(".status", { hasText: word }).first()).toBeVisible();
    for (const h of ["Requirements", "What was not checked", "Decisions", "Assumptions", "What it does not do"]) await expect(report.getByRole("heading", { name: h })).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(tab("Preview")).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(tab("Report")).toBeFocused();
  });

  test("the preview is isolated, keeps its state when enlarged, and restarts", async ({ page }) => {
    await open(page, "web");
    const frame = page.locator("iframe");
    await expect(frame).toHaveAttribute("sandbox", "allow-scripts allow-forms");
    await expect(frame).toHaveAttribute("title", "Bill splitter preview");
    const app = page.frameLocator("iframe");
    await app.locator("#total").fill("100");
    await app.locator("#people").fill("2");
    await expect(app.locator("#each")).toHaveText("$57.50");
    await page.getByRole("button", { name: "Open larger" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    expect((await page.getByRole("dialog").boundingBox())!.width).toBeGreaterThan(1200);
    await expect(app.locator("#each")).toHaveText("$57.50");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Open larger" })).toBeFocused();
    await expect(app.locator("#each")).toHaveText("$57.50");
    await page.getByRole("button", { name: "Restart" }).click();
    await expect(app.locator("#each")).toHaveText("$24.30");
  });

  test("code can be read, scrolled by keyboard and copied", async ({ page, context, browserName }) => {
    if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await open(page, "web");
    await page.getByRole("tab", { name: "Code" }).click();
    await page.getByRole("button", { name: "src/split.js" }).click();
    const pane = page.getByRole("region", { name: "Contents of src/split.js" });
    await expect(pane).toContainText("export function toCents(text)");
    await expect(pane.locator(".t-keyword", { hasText: "export" }).first()).toBeVisible();
    await expect(pane).toHaveAttribute("tabindex", "0");
    await page.getByRole("button", { name: "Copy file" }).click();
    await expect(page.locator(".copy-result")).toHaveText("Copied");
    if (browserName === "chromium") expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("export function share");
  });

  test("the python panel starts from a passing check and runs", async ({ page }) => {
    await open(page, "python");
    await expect(page.getByLabel("Arguments")).toHaveValue("expenses.csv --month 2026-01");
    await page.getByRole("button", { name: "Run", exact: true }).click();
    await expect(page.locator(".run-output")).toContainText("rent");
    await expect(page.locator(".run-ending")).toHaveText("Finished with exit code 0.");
    await page.getByLabel("Arguments").fill('"no such file.csv"');
    await page.getByLabel("Arguments").press("Enter");
    await expect(page.locator(".run-output")).toContainText("No file called no such file.csv");
    await expect(page.locator(".run-ending")).toHaveText("Finished with exit code 1.");
  });

  test("starting again before downloading asks first", async ({ page }) => {
    await open(page, "web");
    page.once("dialog", (d) => d.dismiss());
    await page.getByRole("button", { name: "Start a new request" }).click();
    await expect(page.locator("#verdict")).toBeVisible();
  });
});

test.describe("fit", () => {
  test("nothing scrolls sideways at 320 px, and targets are at least 24 px", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    for (const state of ["empty", "questions", "build", "busy", "stopped", "failed-late", "partial", "python", "storage", "changed", "change-failed"]) {
      await open(page, state, 0.1);
      await expect(page.locator("main > *").first()).toBeVisible();
      const tabs = await page.getByRole("tab").all();
      for (const tab of tabs.length ? tabs : [null]) {
        await tab?.click();
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(over, state).toBeLessThanOrEqual(0);
        const small = await page.evaluate(() => [...document.querySelectorAll("button, summary, input:not([type=file]):not([type=radio]), .option")].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.height < 24 || r.width < 24); }).map((el) => el.textContent));
        expect(small, state).toEqual([]);
      }
    }
  });

  test("reduced motion stops the machine but still shows the layer", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "build");
    await expect(page.locator(".swirl")).toHaveAttribute("data-state", "pouring");
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBeGreaterThan(0);
  });
});

test.describe("changing a finished version", () => {
  const change = (page: Page) => page.getByLabel("What should change?");
  test("the box is empty after a build, takes a short change with a file, and shows what was asked", async ({ page }) => {
    await open(page, "live", 25);
    await box(page).fill("A page that splits a bill between friends");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Build it" }).click();
    await expect(change(page)).toHaveValue("");
    await attach(page, "names.txt", "Ada, Bo");
    await change(page).fill("add undo");
    await change(page).press("Enter");
    await expect(page.getByLabel("Change 1")).toContainText("add undo");
    await expect(page.getByLabel("Change 1")).toContainText("names.txt");
    await expect(page.getByLabel("Your request")).toContainText("splits a bill");
    await expect(page.locator("#verdict")).toBeFocused();
    await expect(page.getByRole("heading", { name: "What changed" })).toBeVisible();
  });
  test("an empty change says what to do", async ({ page }) => {
    await open(page, "web");
    await page.getByRole("button", { name: "Change it" }).click();
    await expect(page.locator("#change-error")).toHaveText("Say what should change, or attach a file that does.");
    await expect(change(page)).toBeFocused();
  });
  test("a file can be dropped on a finished version", async ({ page }) => {
    await open(page, "web");
    await expect(change(page)).toBeEditable();
    expect(await drag(page, "drop")).toBe(true);
    await expect(page.locator(".chip")).toContainText("notes.md");
  });
  test("a change in progress has six steps", async ({ page }) => {
    await open(page, "changing");
    await expect(page.locator(".step")).toContainText("Step 3 of 6");
    await expect(page.locator(".doing")).toContainText("Editing src/main.js");
    await expect(page.locator(".stages li")).toHaveCount(6);
    await expect(page.getByRole("heading", { name: "What I will change" })).toBeVisible();
  });
  for (const [state, title] of [["change-failed", "This change could not be made"], ["change-stopped", "You stopped this change"], ["change-reopened", "You have an unfinished change"]] as const) {
    test(`${state} leads back to the last version`, async ({ page }) => {
      await open(page, state);
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
      await expect(page.getByRole("button", { name: "Start over" })).toHaveCount(0);
      await page.getByRole("button", { name: "Back to the last version" }).click();
      await expect(page.locator("#verdict")).toBeVisible();
      await expect(change(page)).not.toHaveValue("");
    });
  }
  test("a change that broke something says so and can be undone", async ({ page }) => {
    await open(page, "change-broke");
    await expect(page.locator(".verdict")).toContainText("that passed before this change now fail");
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Undo this change" }).click();
    await expect(page.getByRole("button", { name: "Undo this change" })).toHaveCount(0);
    await expect(change(page)).toHaveValue("Add a Clear button");
  });
});
