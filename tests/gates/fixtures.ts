import type { Plan, Spec } from "@/lib/types";

export const request = "Make me a to-do list. Users can add items and delete them. It should remember items after a reload.";

export const rawSpec = () => ({
  title: "To-do list",
  slug: "To Do List!",
  kind: "web",
  summary: "A small to-do list.",
  requirements: [
    { id: "R1", statement: "The app must add items.", given: "an empty list", when: "I add milk", then: "milk is listed", quote: "add items", assumption: null },
    { id: "R2", statement: "The app must delete items.", given: "one item", when: "I delete it", then: "the list is empty", quote: "delete them", assumption: null },
    { id: "R3", statement: "The app must keep items.", given: "one item", when: "I reload", then: "it is listed", quote: null, assumption: "local storage is fine" },
  ],
  edgeCases: [{ input: "", expected: "nothing added" }],
  nonGoals: [] as string[],
  questions: [] as unknown[],
});

export const spec: Spec = { ...rawSpec(), slug: "to-do-list", kind: "web", questions: [], decisions: [] };

export const rawPlan = () => ({
  approach: "A store module and a DOM entry.",
  decisions: [{ what: "localStorage", why: "simple", alternative: "IndexedDB" }],
  visualDirection: "plain",
  files: [
    { path: "index.html", purpose: "page", pure: false, exports: [], imports: [], requirements: [] },
    { path: "styles.css", purpose: "style", pure: false, exports: [], imports: [], requirements: [] },
    {
      path: "src/main.js", purpose: "wire", pure: false, exports: [],
      imports: [{ from: "src/store.js", names: ["addItem", "Store", "LIMIT"] }], requirements: ["R1", "R2"],
    },
    {
      path: "src/store.js", purpose: "data", pure: true,
      exports: [
        { name: "addItem", kind: "function", signature: "addItem(list, text)", behaviour: "returns a new list" },
        { name: "Store", kind: "class", signature: "new Store(storage)", behaviour: "persists" },
        { name: "LIMIT", kind: "const", signature: "LIMIT", behaviour: "max items" },
      ],
      imports: [], requirements: ["R3"],
    },
  ],
  ui: [
    { id: "new-item", role: "textbox", purpose: "item text" },
    { id: "add-button", role: "button", purpose: "add" },
    { id: "list", role: "list", purpose: "items" },
  ],
});

export const plan: Plan = rawPlan() as Plan;

export const pyPlan: Plan = {
  approach: "a", decisions: [], visualDirection: "", ui: [],
  files: [
    { path: "main.py", purpose: "cli", pure: false, exports: [{ name: "main", kind: "function", signature: "main(argv)", behaviour: "" }], imports: [{ from: "calc.py", names: ["add", "Acc", "ZERO"] }], requirements: ["R1", "R2", "R3"] },
    { path: "calc.py", purpose: "maths", pure: true, exports: [
      { name: "add", kind: "function", signature: "add(a, b)", behaviour: "" },
      { name: "Acc", kind: "class", signature: "Acc()", behaviour: "" },
      { name: "ZERO", kind: "const", signature: "ZERO", behaviour: "" },
    ], imports: [], requirements: [] },
  ],
};

export const block = (path: string, body: string) => `=== FILE: ${path} ===\n${body}\n=== END FILE ===\n`;
