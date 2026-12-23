import { describe, expect, it } from "vitest";
import { checkCode, inspectWeb } from "@/lib/gates";
import { plan, pyPlan } from "./fixtures";

const good = {
  "index.html": '<!doctype html><link rel="stylesheet" href="styles.css"><a href="https://example.com">x</a><svg xmlns="http://www.w3.org/2000/svg"></svg><input id="new-item"><button id="add-button"></button><ul id="list"></ul><script type="module" src="./src/main.js"></script>',
  "styles.css": "body { color: red }",
  "src/main.js": 'import { addItem, Store, LIMIT } from "./store.js";\ndocument.createElementNS("http://www.w3.org/2000/svg", "svg");\naddItem([], new Store(LIMIT));\n',
  "src/store.js": "export function addItem(l, t) { return [...l, t]; }\nexport class Store {}\nexport const LIMIT = 9;\n",
};
const all = Object.keys(good);

describe("checkCode", () => {
  it("passes good code", () => {
    expect(checkCode(good, all, plan, "web")).toEqual({ problems: {}, notes: [] });
  });
  it.each([
    ["src/store.js", "export function addItem() {", /line \d/],
    ["src/store.js", "export const LIMIT = 1;", /addItem/],
    ["src/store.js", good["src/store.js"] + "// ... rest of the code\n", /placeholder/],
    ["src/main.js", 'import x from "lodash";', /lodash/],
    ["src/main.js", 'import { gone } from "./store.js";', /gone/],
    ["src/main.js", 'import { addItem } from "./nothing.js";', /nothing\.js/],
    ["src/main.js", 'fetch("https://api.x.com/a");', /remote/],
    ["styles.css", '@import "https://fonts.example/x.css";', /remote/],
    ["styles.css", "a { background: url(//cdn.example/x.png) }", /remote/],
    ["index.html", good["index.html"] + '<img src="https://x.com/a.png">', /remote/],
    ["index.html", "<p>hi</p>", /styles\.css[\s\S]*main\.js/],
    ["index.html", good["index.html"].replace('type="module" ', ""), /module/],
  ])("fails %s: %s", (path, body, re) => {
    const r = checkCode({ ...good, [path]: body }, [path], plan, "web");
    expect(r.problems[path]?.join("\n")).toMatch(re);
  });
  it("finds cycles", () => {
    const files = { ...good, "src/store.js": good["src/store.js"] + 'import "./main.js";\n' };
    expect(JSON.stringify(checkCode(files, ["src/store.js"], plan, "web").problems)).toMatch(/cycle/);
  });
  it("checks python by text", () => {
    const calc = '"""\nimport numpy\n"""\ndef add(a, b):\n    return a + b\nclass Acc:\n    pass\nZERO = 0\n';
    const main = "import sys, os.path\nfrom calc import (\n    add,\n    Acc,\n)\ndef main(argv):\n    print(add(1, 2))\n";
    expect(checkCode({ "calc.py": calc, "main.py": main }, ["calc.py", "main.py"], pyPlan, "python").problems).toEqual({});
    const bad = checkCode({ "calc.py": "def add(:\n    pass\n", "main.py": "import requests\nfrom calc import gone\n" }, ["calc.py", "main.py"], pyPlan, "python").problems;
    expect(bad["calc.py"]!.join()).toMatch(/bracket/);
    expect(bad["main.py"]!.join()).toMatch(/requests[\s\S]*gone/);
  });
});

describe("inspectWeb", () => {
  it("gives one static result per file", () => {
    const r = inspectWeb(good, plan);
    expect(r.map((x) => x.id).sort()).toEqual(all.map((p) => `static:${p}`).sort());
    expect(r.every((x) => x.status === "pass" && x.cause === null && x.layer === "static")).toBe(true);
  });
  it("fails a missing file as load", () => {
    const { "src/store.js": _, ...rest } = good;
    expect(inspectWeb(rest, plan).find((x) => x.file === "src/store.js")).toMatchObject({ status: "fail", cause: "load" });
  });
});

describe("edge cases", () => {
  it("reads tags written without spaces and ignores markup inside scripts", () => {
    const page = good["index.html"] + '<img alt="a"src="https://x.com/a.png">';
    expect(checkCode({ ...good, "index.html": page }, ["index.html"], plan, "web").problems["index.html"]?.join()).toMatch(/remote/);
    const inline = good["index.html"] + '<script>const t = \'<img src="missing.png">\';</script>';
    expect(checkCode({ ...good, "index.html": inline }, ["index.html"], plan, "web").problems).toEqual({});
  });
  it("accepts relative package imports and tuple assignment in python", () => {
    const calc = "def add(a, b):\n    pass\nclass Acc:\n    pass\nZERO, ONE = 0, 1\n";
    const main = "from . import calc\ndef main(argv):\n    return calc.ZERO\n";
    expect(checkCode({ "calc.py": calc, "main.py": main }, ["calc.py", "main.py"], pyPlan, "python").problems).toEqual({});
  });
});
