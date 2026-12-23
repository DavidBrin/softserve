import { describe, expect, it } from "vitest";
import { singleFile } from "@/lib/runner/document";
import { graphProblems, nestedUrl, problemText, transform } from "@/lib/runner/modules";

const shared = globalThis as unknown as Record<string, unknown>;

/** Runs guarded code with a fake clock: every guard call counts as 1 ms, a reset restarts that loop's count. */
async function run(source: string, limit = 50) {
  const stop = (c: { line: number }) => { throw new Error(`loop at ${c.line}`); };
  const env = {
    __ss_c: (_: string, line: number) => ({ line, n: 0 }),
    __ss_g: (c: { line: number; n: number }) => { if (++c.n > limit) stop(c); },
    __ss_r: (v: unknown, ...cs: { n: number }[]) => { cs.forEach((c) => { c.n = 0; }); return v; },
  };
  const code = transform("a.js", source, { guard: true, module: false });
  expect(code.split("\n").length).toBe(source.split("\n").length);
  return new Function(...Object.keys(env), `return (async()=>{${code}\n})()`)(...Object.values(env));
}
const loops = async (source: string, line: number) => expect(run(`const go=()=>{${source}};go()`)).rejects.toThrow(`loop at ${line}`);

describe("loop guards", () => {
  it("stops every kind of loop", async () => {
    await loops("for(;;);", 1);
    await loops("\nwhile(true){}", 2);
    await loops("let i=0\ndo i++\nwhile(true)", 2);
    await loops("const o=[1];for(const x of o)o.push(x)", 1);
    await loops("if(1)while(1);else for(;;);", 1);
    await loops("function*g(){while(true)yield 1}\nfor(const x of g());", 2);
    await loops("for(;;){try{for(;;);}catch{}}", 1);
    await loops("for(;;)for(let i=0;i<2;i++);", 1);
  });
  it("keeps the meaning of finite programs", async () => {
    await run(`globalThis.__r=(async()=>{const out=[]
outer: for (let i=0;i<4;i++) for (let j=0;j<4;j++) { if (j===2) continue outer; if (i===3) break outer; out.push(i*10+j) }
a: b: while(true) { break a }
let n=0
do n++; while(n<3)
if (n===3) do n++; while(n<5); else out.push("no")
for (const k in {x:1,y:2}) out.push(k)
const fns=[]; for (let i=0;i<3;i++) fns.push(()=>i)
out.push(n, ...fns.map(f=>f()))
for await (const x of [1,2]) out.push(x)
const sum=(a)=>{ let t=0; for (const x of a) t+=x; return t }
out.push(sum([1,2,3]))
return out})()`);
    expect(await shared.__r).toEqual([0, 1, 10, 11, 20, 21, "x", "y", 5, 0, 1, 2, 1, 2, 6]);
  });
  it("restarts the clock after await and yield, only in the same function", async () => {
    await run("globalThis.__p=(async()=>{for(let i=0;i<500;i++)await null})()");
    await shared.__p;
    await run("function*g(){for(let i=0;i<500;i++)yield i}\nconst it=g();const step=()=>{for(let i=0;i<40;i++)it.next()};step();step();step()");
    expect(transform("a.js", "async()=>{for(;;){(async()=>{await 1})()}}", { guard: true })).not.toContain("__ss_r");
  });
});

describe("modules", () => {
  it("explains what cannot load", () => {
    const problems = (files: Record<string, string>) => graphProblems(files, ["src/main.js"]).map(problemText);
    expect(problems({ "src/main.js": `import {a} from "./a.js"`, "src/a.js": "export const b=1" })[0]).toBe(`src/main.js line 1: imports "a" from src/a.js, which does not export it. It exports: b`);
    expect(problems({ "src/main.js": `\nimport "./gone.js"` })[0]).toContain("line 2: imports \"./gone.js\", but src/gone.js does not exist");
    expect(problems({ "src/main.js": `import _ from "lodash"` })[0]).toContain("not a file in this project");
    expect(problems({ "src/main.js": `import "./a.js"`, "src/a.js": "let x = ;" })[0]).toMatch(/^src\/a.js line 1: SyntaxError/);
    expect(problems({ "src/main.js": `import {b} from "./a.js"`, "src/a.js": `export * from "./b.js"`, "src/b.js": "export const {b,c:[d]}={}" })).toEqual([]);
  });
  it("reports circular imports for workers", () => {
    expect(nestedUrl({ "a.js": `import "./b.js"`, "b.js": `import "./a.js"` }, "a.js", {})).toEqual({ cycle: ["a.js", "b.js", "a.js"] });
  });
});

describe("singleFile", () => {
  it("works without a DOM, has no guards, and survives odd input", () => {
    const html = singleFile({
      "index.html": `<!DOCTYPE html>\n<html><head><link rel="stylesheet" href="styles.css"></head><body><img src='logo.svg'><script type="module" src="./src/main.js"></script></body></html>`,
      "styles.css": "b{background:url(logo.svg)}", "logo.svg": "<svg/>", "src/main.js": `const s="</script><!--\u2028 \uD800"; while(false);`,
    }, "A <b> & c");
    expect(html).toMatch(/^<!DOCTYPE html>\n<html><head><meta charset="utf-8">/);
    expect(html).toContain("<title>A &lt;b> &amp; c</title>");
    expect(html).not.toContain("__ss_");
    expect(html).not.toContain("Content-Security-Policy");
    expect(html.match(/<\/script>/g)).toHaveLength(2); // import map and main
    expect(html).not.toContain("logo.svg'");
    expect(singleFile({}, "x")).toContain("<title>x</title>");
    expect(singleFile({ "index.html": "<p>hi", "src/main.js": "1" }, "x")).toContain("<p>hi");
  });
});
