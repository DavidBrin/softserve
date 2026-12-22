import { describe, expect, it } from "vitest";
import { applyRepair, parseFiles, parseRepair } from "@/lib/gates";
import { block, plan } from "./fixtures";

describe("parseFiles", () => {
  it("tolerates fences, prose, CRLF, spaced markers and a missing end marker", () => {
    const raw = "Sure!\n```\n===  FILE:  src/main.js  ===\n```js\nlet a;\n```\n===END FILE===\n=== FILE: styles.css ===\nbody{}\n=== FILE: index.html ===\n<p></p>\n=== END FILE ===\n```";
    const p = parseFiles(raw.replace(/\n/g, "\r\n"), ["src/main.js", "styles.css", "index.html"]);
    expect(p.files).toEqual({ "src/main.js": "let a;\n", "styles.css": "body{}\n", "index.html": "<p></p>\n" });
    expect(p.problems).toEqual([]);
  });
  it("marks a last file without end marker as truncated", () => {
    const p = parseFiles(block("a.js", "1") + "=== FILE: b.js ===\nlet", ["a.js", "b.js", "c.js"]);
    expect(p.files).toEqual({ "a.js": "1\n" });
    expect(p.truncated).toEqual(["b.js"]);
    expect(p.problems.join()).toMatch(/b\.js.*cut off/);
    expect(p.problems.join()).toMatch(/c\.js/);
  });
  it("keeps content that mentions markers", () => {
    const body = 'const s = `\n=== END FILE ===\n\n=== FILE: other.js ===\n`;\n  === FILE: b.js ===';
    const p = parseFiles(block("a.js", body) + block("b.js", "2"), ["a.js", "b.js"]);
    expect(p.files).toEqual({ "a.js": body + "\n", "b.js": "2\n" });
  });
  it("maps a bare name to the only expected path and drops extras", () => {
    const p = parseFiles(block("main.js", "1") + block("zzz.js", "2"), ["src/main.js"]);
    expect(p.files).toEqual({ "src/main.js": "1\n" });
    expect(p.problems).toEqual([]);
  });
});

const repairText = `ROOT CAUSE: wrong sum
${block("src/store.js", "export const a = 1;\nexport const b = 2;\nexport const c = 2;")}
=== EDIT: src/store.js ===
<<<<<<< SEARCH
export const a = 1;
=======
export const a = '$&';
>>>>>>> REPLACE
<<<<<<< SEARCH
= 2;
=======
= 3;
>>>>>>> REPLACE
=== END EDIT ===
=== DISPUTE: ui:add ===
the spec says otherwise
=== END DISPUTE ===
`;

describe("repair", () => {
  it("parses all block types", () => {
    const r = parseRepair(repairText);
    expect(r.rootCause).toBe("wrong sum");
    expect(Object.keys(r.files)).toEqual(["src/store.js"]);
    expect(r.edits).toHaveLength(2);
    expect(r.disputes).toEqual([{ checkId: "ui:add", claim: "the spec says otherwise" }]);
    expect(r.problems).toEqual([]);
  });
  it("applies the file first, then edits, and names an ambiguous search", () => {
    const out = applyRepair({}, parseRepair(repairText), plan);
    expect(out.files["src/store.js"]).toBe("export const a = '$&';\nexport const b = 2;\nexport const c = 2;\n");
    expect(out.problems.join()).toMatch(/src\/store\.js.*= 2;/);
  });
  it("matches ignoring indentation and re-indents", () => {
    const out = applyRepair(
      { "src/main.js": "if (a) {\n    x();  \n    y();\n}\n" },
      { rootCause: "", files: {}, disputes: [], truncated: [], problems: [], edits: [{ path: "src/main.js", search: "x();\ny();", replace: "z();" }] },
      plan,
    );
    expect(out).toEqual({ files: { "src/main.js": "if (a) {\n    z();\n}\n" }, problems: [] });
  });
  it("refuses unplanned paths and failed searches", () => {
    const out = applyRepair(
      { "src/main.js": "a\n" },
      { rootCause: "", disputes: [], truncated: [], problems: [], files: { "evil.js": "1" }, edits: [{ path: "src/main.js", search: "missing line\nmore", replace: "" }] },
      plan,
    );
    expect(out.files).toEqual({ "src/main.js": "a\n" });
    expect(out.problems.join("\n")).toMatch(/evil\.js/);
    expect(out.problems.join("\n")).toMatch(/src\/main\.js.*missing line/);
  });
  it("reports a reply with nothing in it and a cut off edit", () => {
    expect(parseRepair("I think so").problems).not.toEqual([]);
    expect(parseRepair("=== EDIT: a.js ===\n<<<<<<< SEARCH\nx").truncated).toEqual(["a.js"]);
  });
});
