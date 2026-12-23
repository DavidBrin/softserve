/* Browser code sent into the frame as text. Plain JavaScript, no backticks and no dollar-brace inside. */

/** Loop guards and error clean-up, shared by the page and the test worker. Defines globals __ss_c, __ss_g, __ss_r. */
export const GUARD = String.raw`
const now = performance.now.bind(performance);
const names = new Map(); // blob URL to project path
const clean = (s) => String(s)
  .replace(/blob:[^\s"')]*?[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, (u) => names.get(u) || u)
  .replace(/data:text\/javascript;charset=utf-8;ss=([^\s",]+),[^\s"'):]*/g, (_, p) => { try { return decodeURIComponent(p) } catch { return p } })
  .replace(/data:[a-z]+\/[^\s"')]{80,}/g, "data:...").replace(/ss:\/\/?\/?/g, "");
let lastLoop = null; // WebKit hides errors thrown from this script ("Script error."), so keep the last one
const LoopError = class LoopGuardError extends Error { constructor(m) { super(m); this.name = "LoopGuardError" } };
{
  const LIMIT = 2000, STARVE = 4000;
  let sent = 0; // when the last ping left; a ping that never lands means the thread never got free
  const wire = new MessageChannel(); wire.port1.onmessage = () => { sent = 0 };
  const stop = (c) => { throw lastLoop = new LoopError("Endless loop: the loop at " + c.at + " ran for more than " + LIMIT / 1000 + " seconds without stopping") };
  const fixed = (k, value) => Object.defineProperty(globalThis, k, { value });
  fixed("__ss_c", (file, line) => { const t = now(); return { at: file + " line " + line, start: t, last: t, step: 1, left: 1 } });
  fixed("__ss_g", (c) => {
    if (--c.left > 0) return;
    const t = now();
    if (t - c.start > LIMIT) stop(c);
    c.step = t - c.last < 1 ? Math.min(c.step * 2, 1024) : 1; // read the clock less often in fast loops
    c.last = t; c.left = c.step;
  });
  fixed("__ss_r", (value, ...clocks) => {
    const t = now();
    if (!sent) { sent = t; wire.port2.postMessage(0) } else if (t - sent > STARVE) stop(clocks[clocks.length - 1]);
    for (const c of clocks) { c.start = c.last = t; c.left = c.step = 1 }
    return value;
  });
}
`;

/** First script in the document. `CFG` is replaced by the settings object. */
export const PAGE = String.raw`(() => {
const cfg = CFG;
GUARD_CODE
{
  const imports = {}, map = document.createElement("script");
  for (const [path, code] of Object.entries(cfg.modules)) {
    const url = URL.createObjectURL(new Blob([code], { type: path.endsWith(".js") ? "text/javascript" : "application/json" }));
    names.set(url, path); imports["ss:/" + path] = url;
  }
  map.type = "importmap"; map.textContent = JSON.stringify({ imports });
  document.currentScript.replaceWith(map);
}
const host = window.parent, W = window, D = document;
const later = setTimeout.bind(W), frame = requestAnimationFrame.bind(W), cancel = cancelAnimationFrame.bind(W);
const say = host.postMessage.bind(host);
const post = (m) => { if (cfg.nonce) say({ ...m, ss: cfg.nonce }, "*") }; // no library calls here: the app could replace them and read the nonce

/* State that outlives a reload. In a check the parent gets every change (a message sent while unloading is
   lost in Chromium) and starts a new frame with it. Only the preview, which
   reports nothing and has no nonce, keeps it in window.name. */
let state = { local: {}, session: {}, step: 0, hash: "", errors: [], ...cfg.state };
const key = "ss:" + cfg.key + ":";
try { if (W.name.startsWith(key)) state = JSON.parse(W.name.slice(key.length)) } catch {}
if (cfg.nonce) W.name = "";
const text = JSON.stringify;
let due = false; const soon = queueMicrotask.bind(W);
const save = () => { if (!cfg.nonce) { W.name = key + text(state); return } if (due) return; due = true; soon(() => { due = false; state.hash = location.hash; post({ t: "state", state }) }) };
if (cfg.nonce) addEventListener("hashchange", save);

/* stand-ins */
const storage = (which) => {
  const data = () => state[which], own = (k) => Object.hasOwn(data(), k);
  const api = {
    getItem: (k) => own(String(k)) ? data()[String(k)] : null,
    setItem: (k, v) => { data()[String(k)] = String(v); save() },
    removeItem: (k) => { delete data()[String(k)]; save() },
    clear: () => { state[which] = {}; save() },
    key: (i) => Object.keys(data())[i] ?? null,
  };
  return new Proxy({}, {
    get: (_, k) => k === "length" ? Object.keys(data()).length : typeof k === "string" ? (Object.hasOwn(api, k) ? api[k] : own(k) ? data()[k] : undefined) : undefined,
    set: (_, k, v) => { api.setItem(k, v); return true },
    has: (_, k) => k in api || own(k),
    deleteProperty: (_, k) => { api.removeItem(k); return true },
    ownKeys: () => Object.keys(data()),
    getOwnPropertyDescriptor: (_, k) => own(k) ? { value: data()[k], writable: true, enumerable: true, configurable: true } : undefined,
  });
};
const stand = (o, k, value) => { try { Object.defineProperty(o, k, { value, configurable: true, writable: true }) } catch {} };
stand(W, "localStorage", storage("local"));
stand(W, "sessionStorage", storage("session"));
stand(W, "alert", () => {});
stand(W, "confirm", () => true);
stand(W, "prompt", (_, d) => d === undefined ? "" : String(d));
let clip = "";
stand(navigator, "clipboard", { writeText: async (t) => { clip = String(t) }, readText: async () => clip });
const blocked = [], block = (m) => { if (blocked.length < 3 && !blocked.includes(m)) blocked.push(m) };
W.fetch = async (u) => { // project .json and .svg files are answered before this
  const m = "fetch(" + JSON.stringify(clean(u && u.url || u).slice(0, 120)) + ") failed: there is no network here, and only the project's own .json and .svg files can be read";
  block(m); throw new TypeError(m);
};
if (state.hash) try { location.hash = state.hash } catch {}
if (cfg.mode === "preview") return;

/* Browsers pause animation frames for frames nobody can see and in background tabs. Never wait for one longer than 100 ms. */
let ids = 0; const frames = new Map();
W.requestAnimationFrame = (fn) => {
  const id = ++ids, run = (t) => { const f = frames.get(id); if (!f) return; frames.delete(id); cancel(f.a); clearTimeout(f.b); fn(t) };
  frames.set(id, { a: frame(run), b: later(() => run(now()), 100) });
  return id;
};
W.cancelAnimationFrame = (id) => { const f = frames.get(id); if (f) { cancel(f.a); clearTimeout(f.b); frames.delete(id) } };

/* errors */
const errors = state.errors, logs = [];
/* scripts written inside index.html: their lines sit cfg.shift below the original */
const inPage = (_, line) => line > cfg.shift ? "index.html:" + (line - cfg.shift) : "(runner)";
const describe = (e) => {
  if (!e || !e.stack) { let t; try { t = typeof e === "object" ? JSON.stringify(e) : String(e) } catch { t = String(e) } return { text: "Uncaught value: " + clean(t), file: null } }
  const at = [...clean(e.stack).replace(/about:srcdoc:(\d+)/g, inPage).matchAll(/(src\/[^\s():]+|index\.html[^():@]*):(\d+)/g)].map((m) => ({ file: decodeURIComponent(m[1]), line: m[2] }));
  const where = at.slice(0, 3).map((a) => a.file + " line " + a.line).join(", called from ");
  return { text: (e.name || "Error") + ": " + clean(e.message) + (where ? " (at " + where + ")" : ""), file: at[0] ? at[0].file.split(" ")[0] : null };
};
const fail = (kind, r) => { if (errors.length < 5 && !errors.some((x) => x.text === r.text)) { errors.push({ kind, ...r }); save(); post({ t: "error", errors }) } };
addEventListener("error", (e) => {
  if (e.target && e.target !== W) {
    const el = e.target, ref = el.getAttribute && (el.getAttribute("src") || el.getAttribute("href"));
    if (el.tagName === "SCRIPT") return fail("load", { text: "A script could not be loaded: " + clean(ref || "inline module"), file: null });
    return block("could not load " + clean(ref || el.tagName).slice(0, 120));
  }
  if (/ResizeObserver loop/.test(e.message)) return;
  const error = e.error || (/^Script error/.test(e.message) ? lastLoop : null); lastLoop = null;
  if (error) return fail(error instanceof LoopError ? "loop" : "throw", describe(error));
  if (/^Script error/.test(e.message)) return fail("throw", { text: "An error in a script written inside index.html (this browser hides its text)", file: "index.html" });
  const at = clean(e.filename || ""), file = at === "about:srcdoc" ? "index.html" : at;
  fail("throw", { text: clean(e.message) + (file ? " (at " + file + " line " + (at === file ? e.lineno : e.lineno - cfg.shift) + ")" : ""), file: /^src\//.test(file) ? file : null });
}, true);
addEventListener("unhandledrejection", (e) => {
  const r = e.reason;
  if (r && r.name === "NotAllowedError") return; // sound and full screen need a real click
  const d = describe(r); d.text = "Unhandled promise rejection: " + d.text;
  fail(r instanceof LoopError ? "loop" : "throw", d);
});
addEventListener("securitypolicyviolation", (e) => block("blocked by the no-network rule: " + clean(e.blockedURI).slice(0, 120)));
const plain = (x) => { if (x && x.stack) return describe(x).text; try { return typeof x === "object" ? JSON.stringify(x) : String(x) } catch { return String(x) } };
for (const k of ["error", "warn"]) { const real = console[k]; console[k] = (...a) => { if (logs.length < 5) logs.push(k + ": " + clean(a.map(plain).join(" ")).slice(0, 300)); real.apply(console, a) } }

/* waiting: timers are slowed in a background tab, so spin on messages there */
const tick = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r() }; c.port2.postMessage(0) });
const sleep = async (ms) => {
  if (!D.hidden) return new Promise((r) => later(r, ms));
  for (const end = now() + ms; now() < end; ) await tick();
};
/** Tries fn until it returns null (no problem). Counts attempts too, so a busy page still gets its chances. */
const poll = async (fn) => {
  const end = now() + (D.hidden ? 3000 : 1000);
  for (let n = 0; ; n++) { const problem = fn(); if (problem === null) return null; if (now() > end && n >= 8) return problem; await sleep(40) }
};

/* looking */
const cut = (s, n) => s.length > n ? s.slice(0, n) + "..." : s;
const squash = (s) => String(s).replace(/\s+/g, " ").trim();
const q = (s) => JSON.stringify(s);
const SEEN = { visibilityProperty: true, checkVisibilityCSS: true };
const shown = (el) => {
  if (!el.isConnected || !el.checkVisibility({ ...SEEN, opacityProperty: true, checkOpacity: true })) return false;
  const r = el.getBoundingClientRect();
  return (r.width > 0 && r.height > 0) || [...el.children].some(shown);
};
const markup = (el, n) => cut(squash(clean(el.outerHTML)), n);
const idsHere = () => { const l = [...D.querySelectorAll("[id]")].map((e) => e.id); return l.length ? "Ids on the page: " + cut(l.join(", "), 400) : "No element on the page has an id" };
const name = (s) => "#" + s.target + (s.css ? " " + s.css : "") + (s.nth ? " [" + s.nth + "]" : "");
const find = (s) => {
  const root = D.getElementById(s.target);
  if (!root) return { missing: 'there is no element with id "' + s.target + '". ' + idsHere() };
  if (!s.css) { if (!s.nth) return { el: root }; const c = root.children[s.nth]; return c ? { el: c } : { missing: "#" + s.target + " has only " + root.children.length + " children. It is: " + markup(root, 400) } }
  let all; try { all = root.querySelectorAll(s.css) } catch { return { missing: q(s.css) + " is not a valid CSS selector", fatal: true } }
  const el = all[s.nth || 0];
  return el ? { el } : { missing: "inside #" + s.target + " " + (all.length ? "only " + all.length + " match " : "nothing matches ") + q(s.css) + (s.nth ? ", and number " + s.nth + " was asked for, counting from 0" : "") + ". #" + s.target + " is: " + markup(root, 500) };
};
const isField = (el) => el.matches("input,textarea,select");
const isTick = (el) => el.matches("input[type=checkbox],input[type=radio]");
const texts = (el) => {
  const parts = [], walk = D.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode()); ) { const p = n.parentElement; if (p && !p.closest("script,style,template") && p.checkVisibility(SEEN)) parts.push(n.data) }
  const all = [parts.join(""), parts.join(" "), el.innerText || ""];
  if (el.matches("select")) all.unshift([...el.selectedOptions].map((o) => o.text).join(" "));
  else if (isField(el)) all.unshift(el.value);
  return all.map(squash);
};
const textNow = (el) => { const t = texts(el).find((x) => x) || ""; return t ? "its text is " + q(cut(t, 300)) : "it has no visible text" + (squash(el.textContent) && !isField(el) ? " (hidden text: " + q(cut(squash(el.textContent), 200)) + ")" : "") };
const valueOf = (el) => isTick(el) ? String(el.checked) : isField(el) || el.matches("output,progress,meter") ? String(el.value) : squash(el.textContent);

/* acting */
const fire = (el, Type, type, init) => el.dispatchEvent(new Type(type, { bubbles: true, cancelable: true, composed: true, view: W, ...init }));
/* Focus is kept here, not in the browser: a frame may not take it without a click, and must not take it from the visitor. */
const canFocus = "a[href],button,input,select,textarea,summary,[tabindex],[contenteditable]";
let active = null;
const focused = () => active && active.isConnected ? active : D.body;
const focus = (el) => {
  const old = focused(), next = el && el.isConnected && el.matches(canFocus) && !el.disabled ? el : null;
  if (el && !next || (next || D.body) === old) return;
  active = next;
  const send = (t, type, bubbles, other) => t && t !== D.body && t.dispatchEvent(new FocusEvent(type, { bubbles, composed: true, relatedTarget: other }));
  send(old, "blur", false, next); send(old, "focusout", true, next);
  if (active === next) { send(next, "focus", false, old); send(next, "focusin", true, old) }
};
for (const P of [HTMLElement, SVGElement]) {
  P.prototype.focus = function () { focus(this) };
  P.prototype.blur = function () { if (focused() === this) focus(null) };
}
Object.defineProperty(D, "activeElement", { get: focused, configurable: true });
D.hasFocus = () => true;
let lastClick = null;
const click = (el) => {
  el.scrollIntoView({ block: "nearest" });
  if (el.disabled || el.matches("fieldset:disabled *")) return; // a person can click it; nothing happens
  const r = el.getBoundingClientRect(), twice = lastClick === el;
  const at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0, detail: twice ? 2 : 1 }, pen = { ...at, pointerId: 1, pointerType: "mouse", isPrimary: true };
  fire(el, PointerEvent, "pointerdown", { ...pen, buttons: 1 });
  if (fire(el, MouseEvent, "mousedown", { ...at, buttons: 1 })) focus(el.closest(canFocus));
  fire(el, PointerEvent, "pointerup", pen); fire(el, MouseEvent, "mouseup", at);
  fire(el, MouseEvent, "click", at);
  if (twice) fire(el, MouseEvent, "dblclick", at);
  lastClick = twice ? null : el;
};
const setValue = (el, v) => {
  const proto = el.matches("textarea") ? HTMLTextAreaElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(el, v);
};
const editable = (el) => {
  if (isField(el) || el.isContentEditable) return el;
  const inside = el.querySelectorAll("input,textarea,select,[contenteditable]");
  return inside.length === 1 ? inside[0] : null;
};
const type = (el, text) => {
  focus(el);
  if (!isField(el)) el.textContent = text;
  else setValue(el, el.maxLength > 0 ? text.slice(0, el.maxLength) : text);
  fire(el, InputEvent, "input", { inputType: "insertText", data: text, cancelable: false });
  fire(el, Event, "change", { cancelable: false });
};
const CODES = { " ": ["Space", 32], Enter: ["Enter", 13], Escape: ["Escape", 27], Tab: ["Tab", 9], Backspace: ["Backspace", 8], Delete: ["Delete", 46], ArrowLeft: ["ArrowLeft", 37], ArrowUp: ["ArrowUp", 38], ArrowRight: ["ArrowRight", 39], ArrowDown: ["ArrowDown", 40], Home: ["Home", 36], End: ["End", 35], PageUp: ["PageUp", 33], PageDown: ["PageDown", 34] };
const ALIAS = { Space: " ", Spacebar: " ", Esc: "Escape", Return: "Enter", Up: "ArrowUp", Down: "ArrowDown", Left: "ArrowLeft", Right: "ArrowRight" };
const press = async (el, combo) => {
  const parts = combo.length > 1 ? combo.split("+") : [combo], last = parts.pop() || "+", k = ALIAS[last] || last;
  const mod = (...n) => parts.some((p) => n.includes(p.toLowerCase()));
  const [code, num] = CODES[k] || (/^[a-z]$/i.test(k) ? ["Key" + k.toUpperCase(), k.toUpperCase().charCodeAt(0)] : /^\d$/.test(k) ? ["Digit" + k, k.charCodeAt(0)] : [k, 0]);
  const init = { key: k, code, keyCode: num, which: num, shiftKey: mod("shift"), ctrlKey: mod("control", "ctrl"), altKey: mod("alt"), metaKey: mod("meta", "cmd") };
  if (el.matches(canFocus)) focus(el);
  let goes = fire(el, KeyboardEvent, "keydown", init);
  if (goes && (k === "Enter" || k.length === 1)) goes = fire(el, KeyboardEvent, "keypress", init);
  if (goes) {
    const button = el.matches("button,summary,input[type=button],input[type=submit],input[type=reset]");
    const dialog = el.closest("dialog[open]") || D.querySelector("dialog:modal");
    if (k === "Enter" && (button || el.matches("a[href]"))) click(el);
    else if (k === " " && (button || isTick(el))) click(el);
    else if (k === "Enter" && el.matches("input") && el.form) {
      const send = [...el.form.elements].find((b) => b.matches("button:not([type=button],[type=reset]),input[type=submit],input[type=image]"));
      if (!send) el.form.requestSubmit(); else if (!send.disabled) fire(send, MouseEvent, "click", { detail: 0 });
    } else if (k === "Escape" && dialog) { if (fire(dialog, Event, "cancel", { bubbles: false })) dialog.close() }
    else if (!init.ctrlKey && !init.metaKey && !init.altKey && el.matches("input,textarea") && !isTick(el) && !button && !el.readOnly && !el.disabled && (k.length === 1 || k === "Backspace")) {
      setValue(el, k === "Backspace" ? el.value.slice(0, -1) : el.value + k);
      fire(el, InputEvent, "input", { inputType: k === "Backspace" ? "deleteContentBackward" : "insertText", data: k.length === 1 ? k : null, cancelable: false });
    }
  }
  await sleep(60); // hold it for a few frames: games read held keys once per frame
  fire(el.isConnected ? el : D.body, KeyboardEvent, "keyup", init);
};
const usable = (el) => shown(el) || [...(el.labels || [])].some(shown);

/* one step: null when it worked, otherwise what was found */
const act = async (s, fn) => {
  let el; const problem = await poll(() => { const f = find(s); if (!f.el) return f.missing; el = f.el; return usable(el) ? null : name(s) + " is on the page but hidden, so a person could not use it. It is: " + markup(el, 200) });
  if (problem) return problem;
  const bad = await fn(el);
  await sleep(20);
  return bad || null;
};
const look = (s, gone, test) => poll(() => { const f = find(s); if (f.fatal) return f.missing; if (!f.el) return gone ? null : f.missing; return test(f.el) });
const has = (el, t) => shown(el) && texts(el).some((x) => x.includes(squash(t)));
// Whole words only, for what must not appear. Same rule as words.ts, which is unit tested.
const letter = /[\p{L}\p{N}_]/u;
const hasWords = (el, t) => {
  const part = squash(t);
  return !!part && shown(el) && texts(el).some((x) => {
    for (let i = x.indexOf(part); i >= 0; i = x.indexOf(part, i + 1)) {
      const end = i + part.length;
      if (!(i > 0 && letter.test(x[i - 1]) && letter.test(part[0])) && !(end < x.length && letter.test(x[end]) && letter.test(part[part.length - 1]))) return true;
    }
    return false;
  });
};
const STEPS = {
  click: (s) => act(s, click),
  type: (s) => act(s, (el) => {
    const field = editable(el);
    if (!field || field.matches("select,input[type=checkbox],input[type=radio],input[type=button],input[type=submit]")) return name(s) + " is not something a person can type into. It is: " + markup(el, 200);
    if (field.disabled || field.readOnly) return name(s) + " is " + (field.disabled ? "disabled" : "read-only") + ", so a person cannot type into it";
    const before = field.value;
    type(field, s.text);
    if (field.matches("input[type=number],input[type=date],input[type=time],input[type=color]") && s.text && !field.value && !before) return "the field did not accept " + q(s.text) + ". It is: " + markup(field, 200);
  }),
  select: (s) => act(s, (el) => {
    const field = editable(el);
    if (!field || !field.matches("select")) return name(s) + " is not a select. It is: " + markup(el, 200);
    const all = [...field.options], o = all.find((o) => o.value === s.value) || all.find((o) => squash(o.text) === squash(s.value));
    if (!o) return "there is no option " + q(s.value) + ". Options: " + cut(all.map((o) => q(o.value)).join(", "), 300);
    focus(field); o.selected = true; fire(field, Event, "input", { cancelable: false }); fire(field, Event, "change", { cancelable: false });
  }),
  press: (s) => act(s, (el) => press(el, s.key)),
  expectText: (s) => look(s, false, (el) => has(el, s.contains) ? null : (shown(el) ? "" : name(s) + " is hidden or empty, and ") + textNow(el)),
  expectNoText: (s) => look(s, true, (el) => hasWords(el, s.contains) ? textNow(el) : null),
  expectValue: (s) => look(s, false, (el) => valueOf(el) === s.equals || (isTick(el) && s.equals === (el.checked ? "checked" : "")) ? null : "its value is " + q(cut(valueOf(el), 300))),
  expectVisible: (s) => look(s, false, (el) => shown(el) ? null : name(s) + " is hidden or has no size. It is: " + markup(el, 200)),
  expectHidden: (s) => look(s, true, (el) => shown(el) ? name(s) + " is visible. It is: " + markup(el, 200) : null),
  expectCount: (s) => poll(() => {
    const root = D.getElementById(s.target);
    if (!root) return s.count === 0 ? null : find(s).missing;
    let all; try { all = [...root.querySelectorAll(s.css)] } catch { return q(s.css) + " is not a valid CSS selector" }
    const seen = all.filter((el) => el.tagName === "OPTION" || shown(el));
    return seen.length === s.count ? null : "there are " + seen.length + (all.length > seen.length ? " visible (and " + (all.length - seen.length) + " hidden)" : "") + ". #" + s.target + " is: " + markup(root, 500);
  }),
  wait: async (s) => { await sleep(Math.min(Math.max(0, s.ms), 5000)); return null },
};
const WORDS = {
  click: (s, n) => "click " + n, type: (s, n) => "type " + q(s.text) + " into " + n, select: (s, n) => "select " + q(s.value) + " in " + n, press: (s, n) => "press " + s.key + " on " + n,
  expectText: (s, n) => "expect " + n + " to show " + q(s.contains), expectNoText: (s, n) => "expect " + n + " not to show " + q(s.contains), expectValue: (s, n) => "expect " + n + " to have the value " + q(s.equals),
  expectVisible: (s, n) => "expect " + n + " to be visible", expectHidden: (s, n) => "expect " + n + " to be hidden", expectCount: (s) => "expect " + s.count + " of " + q(s.css) + " in #" + s.target,
  wait: (s) => "wait " + s.ms + " ms", reload: () => "reload the page",
};
const words = (s) => WORDS[s.do] ? WORDS[s.do](s, s.target ? name(s) : "") : String(s.do);
const extra = () => errors.map((e) => "\nUncaught error: " + e.text).join("") + (blocked.length ? "\nAlso: " + blocked.join("; ") : "") + (logs.length ? "\nConsole: " + logs.join("\n") : "");
const cause = () => errors.some((e) => e.kind === "loop") ? "timeout" : errors.length ? (errors[0].kind === "load" ? "load" : "throw") : "assert";
const fileOf = () => { const e = errors.find((x) => x.file); return e ? e.file : null };

const boot = async () => {
  await sleep(150);
  const inked = (n) => n.nodeType === 3 && n.data.trim();
  const something = () => [...D.body.childNodes].some(inked) || [...D.body.querySelectorAll("*")].some((el) => {
    if (el.matches("script,style,template") || !shown(el)) return false;
    if (el.matches("canvas,svg,img,video,input,button,select,textarea,progress,meter") || [...el.childNodes].some(inked)) return true;
    const c = getComputedStyle(el); return c.backgroundImage !== "none" || !/^(transparent|rgba\(.*, 0\))$/.test(c.backgroundColor) || parseFloat(c.borderTopWidth) > 0;
  });
  const empty = await poll(() => something() ? null : "The page is blank: nothing visible was drawn. The body is: " + markup(D.body, 300));
  if (errors.length || empty) return post({ t: "done", ok: false, cause: cause(), file: fileOf(), detail: (empty || "The page started with an error.") + extra() });
  post({ t: "done", ok: true, detail: blocked.join("; ") });
};
const check = async () => {
  const steps = cfg.steps;
  for (let i = state.step; i < steps.length; i++) {
    const s = steps[i]; state.step = i; save();
    post({ t: "step", i, words: words(s) });
    if (s.do !== "click") lastClick = null;
    if (s.do === "reload") {
      dispatchEvent(new Event("beforeunload")); dispatchEvent(new Event("pagehide"));
      state.step = i + 1; state.hash = location.hash;
      return post({ t: "reload", state });
    }
    if (s.do === "click" || s.do === "press") { state.step = i + 1; save() } // if the app reloads itself here, carry on after this step
    let problem;
    try { problem = STEPS[s.do] ? await STEPS[s.do](s) : "this kind of step does not exist" } catch (e) { problem = describe(e).text }
    if (problem) {
      const did = steps.slice(0, i).map(words);
      return post({ t: "done", ok: false, cause: cause(), file: fileOf(), detail: "Step " + (i + 1) + " of " + steps.length + " failed: " + words(s) + "\nFound: " + problem + (did.length ? "\nSteps before it: " + did.join("; ") : "") + extra() });
    }
  }
  const loop = errors.find((e) => e.kind === "loop");
  if (loop) return post({ t: "done", ok: false, cause: "timeout", file: loop.file, detail: "Every step passed, but the page froze." + extra() });
  post({ t: "done", ok: true, detail: errors.length ? "Passed, with an uncaught error: " + errors[0].text : "" });
};
let going = false;
const go = async () => { if (going) return; going = true; try { await sleep(30); if (!active) focus(D.querySelector("[autofocus]")); await (cfg.mode === "boot" ? boot() : check()) } catch (e) { post({ t: "done", ok: false, cause: "throw", file: null, detail: "The check could not run: " + describe(e).text + extra() }) } };
addEventListener("load", go);
later(go, 5000); // a page whose load event never comes
post({ t: "hello" });
})()`.replace("GUARD_CODE", () => GUARD);
