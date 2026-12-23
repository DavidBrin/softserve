import { GUARD } from "./page-harness";
import { dataUrl } from "./modules";

/* A small node:test and node:assert/strict for the browser. Same rule as page-harness: no backticks inside. */

export const TEST_NAMES = ["test", "it", "describe", "beforeEach", "afterEach", "default"];
export const ASSERT_NAMES = ["ok", "equal", "notEqual", "deepEqual", "notDeepEqual", "strictEqual", "notStrictEqual", "deepStrictEqual", "notDeepStrictEqual", "throws", "doesNotThrow", "rejects", "match", "AssertionError", "strict", "default"];

const shim = (key: string, names: string[]) =>
  dataUrl("x.js", `const m=globalThis.__ss_${key};${names.map((n) => n === "default" ? `export default m.default;` : `export const ${n}=m.${n};`).join("")}`);
const TEST = shim("test", TEST_NAMES), ASSERT = shim("assert", ASSERT_NAMES);
export const BUILTINS: Record<string, string[]> = { "node:test": TEST_NAMES, "node:assert/strict": ASSERT_NAMES, "node:assert": ASSERT_NAMES };
export const BUILTIN_URLS: Record<string, string> = { "node:test": TEST, "node:assert/strict": ASSERT, "node:assert": ASSERT };

/** `TEST_URL` is replaced by the test module. Each result is posted as soon as it is known. */
const WORKER = String.raw`
const post = postMessage.bind(self), later = setTimeout.bind(self), stopTimer = clearTimeout.bind(self);
/* Only this script may report. Generated modules are imported later and find no way to post. */
for (let o = self; o; o = Object.getPrototypeOf(o)) delete o.postMessage;
GUARD_CODE
if (!crypto.randomUUID) crypto.randomUUID = () => "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (+c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> +c / 4).toString(16));

/* printing values */
const show = (v, depth = 0, seen = []) => {
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "bigint") return v + "n";
  if (Object.is(v, -0)) return "-0";
  if (typeof v === "function") return "[" + (/^class\b/.test(Function.prototype.toString.call(v)) ? "class " : "function ") + (v.name || "anonymous") + "]";
  if (v === null || typeof v !== "object") return String(v);
  if (seen.includes(v)) return "[Circular]";
  if (v instanceof Error) return v.name + ": " + v.message;
  if (v instanceof Date) return isNaN(v) ? "Invalid Date" : v.toISOString();
  if (v instanceof RegExp) return String(v);
  if (depth > 4) return Array.isArray(v) ? "[...]" : "{...}";
  const next = [...seen, v], sub = (x) => show(x, depth + 1, next), few = (l) => l.length > 50 ? [...l.slice(0, 50), "... " + (l.length - 50) + " more"] : l;
  const kind = v.constructor && v.constructor.name, tag = kind && kind !== "Object" && kind !== "Array" ? kind + " " : Object.getPrototypeOf(v) === null ? "[no prototype] " : "";
  if (Array.isArray(v)) return tag + "[" + few(Array.from(v, sub)).join(", ") + "]";
  if (ArrayBuffer.isView(v) && !(v instanceof DataView)) return tag + "[" + few(Array.from(v, String)).join(", ") + "]";
  if (v instanceof Map) return "Map {" + few([...v].map(([k, x]) => sub(k) + " => " + sub(x))).join(", ") + "}";
  if (v instanceof Set) return "Set {" + few([...v].map(sub)).join(", ") + "}";
  return tag + "{" + few(Reflect.ownKeys(v).filter((k) => Object.prototype.propertyIsEnumerable.call(v, k)).map((k) => (typeof k === "symbol" ? "[" + String(k) + "]" : /^[\w$]+$/.test(k) ? k : JSON.stringify(k)) + ": " + sub(v[k]))).join(", ") + "}";
};
const brief = (v) => { let s; try { s = show(v) } catch { s = "[unprintable]" } return s.length > 600 ? s.slice(0, 600) + "..." : s };

/* deep strict equality: null when equal, otherwise the path of the first difference */
const differ = (a, b, path = "", pairs = []) => {
  if (Object.is(a, b)) return null;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return path || "the value itself";
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b) || Object.prototype.toString.call(a) !== Object.prototype.toString.call(b)) return (path || "the value itself") + " (different types)";
  if (pairs.some(([x, y]) => x === a && y === b)) return null;
  pairs = [...pairs, [a, b]];
  const here = path || "the value itself";
  if (a instanceof Date && !Object.is(a.getTime(), b.getTime())) return here;
  if (a instanceof RegExp && (String(a) !== String(b) || a.lastIndex !== b.lastIndex)) return here;
  if (a instanceof Error && (a.message !== b.message || a.name !== b.name)) return here;
  if ((a instanceof Number || a instanceof String || a instanceof Boolean) && !Object.is(a.valueOf(), b.valueOf())) return here;
  if (a instanceof Set || a instanceof Map) {
    if (a.size !== b.size) return path + ".size";
    const left = [...b.keys()];
    for (const k of a.keys()) {
      let i = left.findIndex((x) => Object.is(x, k)); if (i < 0) i = left.findIndex((x) => typeof x === "object" && differ(k, x, "", pairs) === null && (a instanceof Set || differ(a.get(k), b.get(x), "", pairs) === null));
      if (i < 0) return path + " entry " + brief(k);
      const other = left.splice(i, 1)[0];
      if (a instanceof Map) { const d = differ(a.get(k), b.get(other), path + ".get(" + brief(k) + ")", pairs); if (d) return d }
    }
  }
  if (Array.isArray(a) && a.length !== b.length) return path + ".length (" + a.length + " and " + b.length + ")";
  const own = (o) => Reflect.ownKeys(o).filter((k) => Object.prototype.propertyIsEnumerable.call(o, k)), ka = own(a), kb = own(b);
  for (const k of new Set([...ka, ...kb])) {
    const at = path + (Array.isArray(a) ? "[" + String(k) + "]" : "." + String(k));
    if (!ka.includes(k)) return at + " (missing in actual)";
    if (!kb.includes(k)) return at + " (not expected)";
    const d = differ(a[k], b[k], at, pairs); if (d) return d;
  }
  return null;
};

class AssertionError extends Error {
  constructor(o) { super(o.message); this.name = "AssertionError"; this.code = "ERR_ASSERTION"; this.actual = o.actual; this.expected = o.expected; this.operator = o.operator }
}
const lose = (message, text, actual, expected, operator) => { if (message instanceof Error) throw message; throw new AssertionError({ message: message === undefined ? text : message + "\n" + text, actual, expected, operator }) };
const both = (a, e) => "expected: " + brief(e) + "\nactual:   " + brief(a);
const ok = (v, m) => { if (!v) lose(m, "expected a truthy value, got " + brief(v), v, true, "ok") };
const equal = (a, e, m) => { if (!Object.is(a, e)) lose(m, both(a, e) + (typeof a === "object" && typeof e === "object" && a && e && differ(a, e) === null ? "\n(the contents match, but they are two different objects)" : ""), a, e, "strictEqual") };
const notEqual = (a, e, m) => { if (Object.is(a, e)) lose(m, "expected a value other than " + brief(e), a, e, "notStrictEqual") };
const deepEqual = (a, e, m) => { const d = differ(a, e); if (d) lose(m, both(a, e) + "\nfirst difference: " + d, a, e, "deepStrictEqual") };
const notDeepEqual = (a, e, m) => { if (differ(a, e) === null) lose(m, "expected something different from " + brief(e), a, e, "notDeepStrictEqual") };
const match = (s, r, m) => { if (typeof s !== "string" || !new RegExp(r.source, r.flags.replace(/[gy]/g, "")).test(s)) lose(m, "expected text matching " + r + "\nactual:   " + brief(s), s, r, "match") };
/* does a caught error fit what the test asked for? */
const fits = (err, want, m) => {
  if (want === undefined) return;
  const no = (text) => lose(m, text + "\nactual:   " + brief(err), err, want, "throws");
  if (want instanceof RegExp) { if (!want.test(String(err))) no("expected an error matching " + want); return }
  if (typeof want === "function") {
    if (want.prototype !== undefined && err instanceof want) return;
    if (want === Error || Error.isPrototypeOf(want)) no("expected an error of type " + want.name);
    if (want.call({}, err) !== true) no("the validation function did not return true"); return;
  }
  if (typeof want !== "object" || want === null) throw new TypeError("the expected error must be a class, a regular expression, a function or an object");
  for (const k of want instanceof Error ? ["name", "message", ...Object.keys(want)] : Object.keys(want)) {
    const got = err == null ? undefined : err[k], w = want[k];
    if (w instanceof RegExp && typeof got === "string" ? !w.test(got) : differ(got, w) !== null) no("expected error." + k + " to be " + brief(w) + ", got " + brief(got));
  }
};
const args = (want, m) => typeof want === "string" ? [undefined, want] : [want, m];
const callable = (f) => { if (typeof f !== "function") throw new TypeError("the first argument must be a function, got " + brief(f)) };
const throws = (f, want, m) => { callable(f); [want, m] = args(want, m); let e; try { f() } catch (x) { if (x instanceof LoopError) throw x; e = { x } } if (!e) lose(m, "expected the function to throw" + (want ? " " + (want.name || brief(want)) : "") + ", but it did not", undefined, want, "throws"); fits(e.x, want, m) };
const doesNotThrow = (f, want, m) => { callable(f); [want, m] = args(want, m); try { f() } catch (e) { if (e instanceof LoopError) throw e; lose(m, "expected no error, but it threw " + brief(e), e, want, "doesNotThrow") } };
const rejects = async (p, want, m) => { [want, m] = args(want, m); let e; const it = typeof p === "function" ? p() : p; if (!it || typeof it.then !== "function") throw new TypeError("rejects needs a promise or an async function, got " + brief(it)); try { await it } catch (x) { if (x instanceof LoopError) throw x; e = { x } } if (!e) lose(m, "expected the promise to reject, but it resolved", undefined, want, "rejects"); fits(e.x, want, m) };
const assert = (v, m) => ok(v, m);
Object.assign(assert, { ok, equal, notEqual, deepEqual, notDeepEqual, strictEqual: equal, notStrictEqual: notEqual, deepStrictEqual: deepEqual, notDeepStrictEqual: notDeepEqual, throws, doesNotThrow, rejects, match, AssertionError });
assert.strict = assert; assert.default = assert;

/* collecting: suites run at once, tests run after the file has loaded */
const root = { title: "", up: null, before: [], after: [] }; let suite = root; const tests = [], suites = [];
const split = (a) => { const f = a.find((x) => typeof x === "function"); return { title: typeof a[0] === "string" ? a[0] : (f && f.name) || "unnamed test", f, o: a.find((x) => x && typeof x === "object") || {} } };
const test = (...a) => { const { title, f, o } = split(a); tests.push({ title, f, suite, skip: o.skip || o.todo || !f }); return Promise.resolve() };
const describe = (...a) => {
  const { title, f } = split(a), outer = suite; suite = { title, up: outer, before: [], after: [] };
  try { const r = f && f(); if (r && r.then) suites.push(r) } finally { suite = outer }
  return Promise.resolve();
};
const kit = { test, it: test, describe, beforeEach: (f) => { suite.before.push(f) }, afterEach: (f) => { suite.after.push(f) } };
kit.default = Object.freeze(Object.assign((...a) => test(...a), kit));
Object.freeze(kit); Object.freeze(assert);
Object.defineProperty(globalThis, "__ss_test", { value: kit }); Object.defineProperty(globalThis, "__ss_assert", { value: assert });

/* running */
let stray = null; // errors thrown outside the test's own promise
const onStray = (e) => { e.preventDefault(); const x = e.reason !== undefined ? e.reason : e.error || lastLoop || new Error(e.message === "Script error." ? "an error was thrown in a callback, after or outside the test's own promise" : e.message); if (stray) stray(x) };
addEventListener("error", onStray); addEventListener("unhandledrejection", onStray);
const explain = (e) => {
  const at = e && e.stack ? [...clean(e.stack).matchAll(/((?:src|tests)\/[^\s():@]+):(\d+)/g)].map((m) => m[1] + " line " + m[2]) : [];
  const kind = e instanceof LoopError ? "timeout" : e instanceof AssertionError || (e && e.code === "ERR_ASSERTION") ? "assert" : "throw";
  const text = e && e.stack ? (kind === "assert" ? "" : e.name + ": ") + clean(e.message) : "threw " + brief(e);
  const from = at.find((x) => x.startsWith("src/"));
  return { cause: kind, detail: text + (at.length ? "\nat " + [...new Set(at)].slice(0, 4).join(", called from ") : ""), file: from ? from.split(" ")[0] : null };
};
const chain = (s) => { const l = []; for (; s; s = s.up) l.unshift(s); return l };
const WAIT = 3000;
const attempt = (t) => new Promise((done) => {
  const timer = later(() => done({ cause: "timeout", detail: "The test did not finish within " + WAIT / 1000 + " seconds: a promise it waits for never settled", file: null }), WAIT);
  stray = (e) => { stopTimer(timer); done(explain(e)) };
  (async () => {
    const all = chain(t.suite), context = { name: t.title, diagnostic() {} }; let bad = null;
    try { for (const s of all) for (const f of s.before) await f(context); await t.f(context) } catch (e) { bad = { e } }
    try { for (const s of all.reverse()) for (const f of s.after) await f(context) } catch (e) { bad = bad || { e } }
    await new Promise((r) => later(r, 0)); // let stray rejections surface
    stopTimer(timer); done(bad ? explain(bad.e) : null);
  })();
});
(async () => {
  try { await import("TEST_URL"); await Promise.all(suites) } catch (e) { return post({ t: "load", ...explain(e) }) }
  post({ t: "plan", tests: tests.map((t) => ({ title: t.title, groups: chain(t.suite).map((s) => s.title).filter(Boolean) })) });
  for (let i = 0; i < tests.length; i++) {
    post({ t: "start", i });
    if (tests[i].skip) { post({ t: "result", i, skip: true }); continue }
    const bad = await attempt(tests[i]); stray = null;
    post({ t: "result", i, bad });
  }
  post({ t: "end" });
})();
`.replace("GUARD_CODE", () => GUARD);

export const workerUrl = (testUrl: string) => dataUrl("worker.js", WORKER.replace("TEST_URL", () => testUrl));

/** The page around the workers: starts one per file and passes their messages on. */
export const WORKER_HOST = String.raw`(() => {
const cfg = CFG; document.currentScript.remove();
const host = window.parent, post = (m) => host.postMessage({ ...m, ss: cfg.nonce }, "*"), live = new Map();
addEventListener("message", (e) => {
  if (e.source !== host || !e.data || e.data.ss !== cfg.nonce) return;
  const m = e.data;
  if (m.t === "stop") { const w = live.get(m.id); if (w) w.terminate(); live.delete(m.id) }
  else if (m.t === "send") { const w = live.get(m.id); if (w) w.postMessage(m.body) }
  else if (m.t === "spawn") {
    try {
      const w = new Worker(m.url, { type: "module" }); live.set(m.id, w);
      w.onmessage = (e) => post({ ...e.data, id: m.id });
      w.onerror = (e) => { e.preventDefault(); post({ id: m.id, t: "crash", detail: String(e.message || "the worker could not start") }) };
    } catch (e) { post({ id: m.id, t: "crash", detail: String(e) }) }
  }
});
post({ t: "hello" });
})()`;
