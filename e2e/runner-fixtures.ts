import type { Page } from "@playwright/test";
import type { CheckResult, FileMap, Runner } from "../src/lib/types";

const page = (body: string) => `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>App</title><link rel="stylesheet" href="styles.css"></head>\n<body>\n${body}\n<script type="module" src="src/main.js"></script></body></html>`;
export const web = (body: string, main: string, more: FileMap = {}): FileMap => ({ "index.html": page(body), "styles.css": "body{font-family:sans-serif}", "src/main.js": main, ...more });

export const TODO = web(`<h1>To do</h1><form id="add-form"><input id="new-item" required maxlength="40"><button>Add</button></form>
<select id="filter"><option value="all">All</option><option value="open">Still open</option></select><ul id="list"></ul><p id="left"></p>`,
`import { add, left, visible } from "./model.js";
import { load, save } from "./store.js";
let items = load();
const $ = (id) => document.getElementById(id);
function draw() {
  $("list").replaceChildren(...visible(items, $("filter").value).map((item) => {
    const li = document.createElement("li"), box = document.createElement("input"), del = document.createElement("button");
    box.type = "checkbox"; box.checked = item.done; box.onchange = () => { item.done = box.checked; commit(); };
    del.textContent = "Delete"; del.className = "delete"; del.onclick = () => { items = items.filter((x) => x !== item); commit(); };
    li.append(box, " " + item.text + " ", del); return li;
  }));
  $("left").textContent = left(items) + " left";
}
function commit() { save(items); draw(); }
$("add-form").addEventListener("submit", (e) => { e.preventDefault(); items = add(items, $("new-item").value); $("new-item").value = ""; commit(); });
$("filter").addEventListener("change", draw);
draw();
`, {
  "src/model.js": `export const add = (items, text) => text.trim() ? [...items, { text: text.trim(), done: false }] : items;
export const left = (items) => items.filter((i) => !i.done).length;
export const visible = (items, filter) => filter === "open" ? items.filter((i) => !i.done) : items;
`,
  "src/store.js": `export const load = () => JSON.parse(localStorage.getItem("todo") ?? "[]");
export const save = (items) => localStorage.setItem("todo", JSON.stringify(items));
`,
});

export async function open(p: Page) {
  await p.goto("/dev/runner");
  await p.locator("#state", { hasText: "ready" }).waitFor();
}
type Lib = { createRunner(o?: { limits?: Record<string, number>; inspectWeb?: () => CheckResult[] }): Runner; singleFile(f: FileMap, t: string): string };
/** Runs fn in the page with a runner. */
export const using = <A, R>(p: Page, fn: (lib: Lib, arg: A) => Promise<R>, arg: A): Promise<R> =>
  p.evaluate(([code, a]) => (0, eval)(`(${code})`)((window as unknown as { softserve: Lib }).softserve, a), [fn.toString(), arg] as const) as Promise<R>;
export const brief = (rs: CheckResult[]) => rs.map((r) => `${r.id} ${r.status}${r.cause ? ` ${r.cause}` : ""}`);
