import { parse, type Node } from "acorn";
import { simple } from "acorn-walk";
import type { CheckResult, FileMap, Gates, Kind, Plan } from "../types";
import { findCycle, resolvePath } from "./shared";
import { pyDefines, pyImports, pyModulePath, scanPython } from "./python";
import { STDLIB } from "./stdlib";

type Cause = "load" | "assert";
export interface Issue { text: string; cause: Cause }
interface JsImport { line: number; source: string; names: string[] }
export interface JsModule { error: string | null; exports: Set<string>; star: boolean; imports: JsImport[]; remote: number[]; comments: { line: number; text: string }[] }

const REMOTE = /^\s*(https?:|wss?:|\/\/)/i;
const PLACEHOLDER = /rest of (the |your )?(code|file|implementation|function|class|logic|styles?|methods?)\b|(existing|previous) code (here|remains|unchanged|stays|goes|\.\.\.|…)|(\.\.\.|…) ?(existing|previous) |^\W*(keep |the )*existing code\W*$|implementation (goes )?here|your code (goes )?here|remains? (the same|unchanged)\s*(\.\.\.|…)/i;

export function parseJs(src: string) {
  const comments: JsModule["comments"] = [];
  const ast = parse(src, {
    sourceType: "module", ecmaVersion: "latest", locations: true,
    onComment: (_b, text, _s, _e, loc) => comments.push({ line: loc!.line, text }),
  });
  return { ast, comments };
}
export const jsError = (e: unknown) => {
  const err = e as Error & { loc?: { line: number } };
  return `line ${err.loc?.line ?? 1}: ${err.message.replace(/\s*\(\d+:\d+\)$/, "")}`;
};

export function readModule(src: string): JsModule {
  const mod: JsModule = { error: null, exports: new Set(), star: false, imports: [], remote: [], comments: [] };
  let parsed: ReturnType<typeof parseJs>;
  try {
    parsed = parseJs(src);
  } catch (e) {
    return { ...mod, error: jsError(e) };
  }
  mod.comments = parsed.comments;
  const name = (n: any): string => n.name ?? n.value;
  const binding = (p: any) => {
    if (!p) return;
    if (p.type === "Identifier") mod.exports.add(p.name);
    else for (const c of p.properties ?? p.elements ?? []) binding(c?.value ?? c?.argument ?? c);
  };
  /** the start of a string or template literal, if the node is one */
  const head = (n: any): string =>
    !n ? "" : n.type === "Literal" && typeof n.value === "string" ? n.value
      : n.type === "TemplateLiteral" ? n.quasis[0].value.raw
      : n.type === "BinaryExpression" ? head(n.left) : "";
  const at = (n: Node) => n.loc!.start.line;
  const remote = (node: Node, value: any) => {
    if (REMOTE.test(head(value))) mod.remote.push(at(node));
  };
  const add = (n: any, names: string[]) => mod.imports.push({ line: at(n), source: String(n.source.value), names });
  const callee = (c: any): string => c.name ?? c.property?.name ?? "";

  simple(parsed.ast, {
    ImportDeclaration(n: any) {
      add(n, n.specifiers.flatMap((s: any) => (s.type === "ImportSpecifier" ? [name(s.imported)] : s.type === "ImportDefaultSpecifier" ? ["default"] : [])));
    },
    ExportNamedDeclaration(n: any) {
      for (const d of n.declaration?.declarations ?? []) binding(d.id);
      if (n.declaration?.id) mod.exports.add(n.declaration.id.name);
      for (const s of n.specifiers) mod.exports.add(name(s.exported));
      if (n.source) add(n, n.specifiers.map((s: any) => name(s.local)));
    },
    ExportDefaultDeclaration() { mod.exports.add("default"); },
    ExportAllDeclaration(n: any) {
      if (n.exported) mod.exports.add(name(n.exported));
      else mod.star = true;
      add(n, []);
    },
    ImportExpression(n: any) {
      if (n.source.type === "Literal") add(n, []);
      else remote(n, n.source);
    },
    CallExpression(n: any) {
      const f = callee(n.callee);
      if (f === "fetch" || f === "importScripts" || f === "sendBeacon") remote(n, n.arguments[0]);
      if (f === "open" && n.arguments.length >= 2) remote(n, n.arguments[1]);
      if (f === "setAttribute" && head(n.arguments[0]) === "src") remote(n, n.arguments[1]);
    },
    NewExpression(n: any) {
      if (/^(WebSocket|EventSource|Worker|SharedWorker|Audio|FontFace|Request)$/.test(callee(n.callee)))
        for (const a of n.arguments) remote(n, a);
    },
    AssignmentExpression(n: any) {
      if (n.left.property?.name === "src") remote(n, n.right);
    },
    Literal(n: any) { if (typeof n.value === "string") markup(n, n.value); },
    TemplateElement(n: any) { markup(n, n.value.raw); },
  });
  function markup(node: Node, text: string) {
    if (/<(script|img|iframe|audio|video|source|embed)\b[^>]*\ssrc\s*=\s*["']?(https?:)?\/\/|<link\b[^>]*\shref\s*=\s*["']?(https?:)?\/\/|@import\s+(url\()?["']?(https?:)?\/\/|url\(\s*["']?(https?:)?\/\//i.test(text))
      mod.remote.push(at(node));
  }
  return mod;
}

const lineOf = (s: string, index: number) => s.slice(0, index).split("\n").length;
const blankComments = (s: string, re: RegExp) => s.replace(re, (m) => m.replace(/[^\n]/g, " "));
const local = (ref: string) => ref && !REMOTE.test(ref) && !/^([a-z]+:|#)/i.test(ref);

/** Every problem with one file, given what else exists or is planned. */
export function inspectFile(path: string, files: FileMap, plan: Plan, kind: Kind, modules: Map<string, JsModule>): { issues: Issue[]; notes: string[]; deps: string[] } {
  const issues: Issue[] = [];
  const notes: string[] = [];
  const deps: string[] = [];
  const planned = plan.files.find((f) => f.path === path);
  const known = new Set([...plan.files.map((f) => f.path), ...Object.keys(files)]);
  const bad = (text: string, cause: Cause = "load") => issues.push({ text, cause });
  const src = files[path];
  if (src === undefined) {
    bad(`${path} was not returned; send the whole file.`);
    return { issues, notes, deps };
  }
  if (!src.trim()) bad(`${path} is empty.`);
  const lines = src.replace(/\n$/, "").split("\n").length;
  if (lines > 600) bad(`${path} has ${lines} lines; the limit is 600.`, "assert");
  const placeholder = (line: number, text: string) => {
    if (PLACEHOLDER.test(text.trim())) bad(`line ${line}: placeholder comment "${text.trim().slice(0, 80)}"; write the whole code out.`, "assert");
  };
  const remote = (line: number) => bad(`line ${line}: remote load; nothing may be loaded from the network, so include it in the project.`, "assert");
  const missingExports = (has: (name: string) => boolean) => {
    for (const e of planned?.exports ?? []) if (!has(e.name)) bad(`${path} does not export "${e.name}" (planned ${e.kind} ${e.signature}).`);
  };
  const notePlanned = (target: string, names: string[]) => {
    for (const n of names)
      if (!planned?.imports.some((i) => i.from === target && i.names.includes(n))) notes.push(`${path} also imports "${n}" from ${target}.`);
  };

  if (path.endsWith(".js")) {
    const mod = modules.get(path) ?? readModule(src);
    if (mod.error) {
      bad(mod.error);
      return { issues, notes, deps };
    }
    for (const c of mod.comments) placeholder(c.line, c.text);
    mod.remote.forEach(remote);
    missingExports((n) => mod.exports.has(n) || mod.star);
    for (const i of mod.imports) {
      if (REMOTE.test(i.source)) remote(i.line);
      else if (!/^\.{0,2}\//.test(i.source))
        bad(`line ${i.line}: cannot import "${i.source}"; there are no packages or node modules, only relative imports of project files.`);
      else {
        const target = i.source.startsWith("/") ? i.source.slice(1) : resolvePath(path, i.source);
        if (!target || !known.has(target)) {
          bad(`line ${i.line}: "${i.source}" does not resolve to a project file${known.has(`${target}.js`) ? "; add the .js extension" : ""}.`);
          continue;
        }
        deps.push(target);
        const other = modules.get(target) ?? (files[target] !== undefined && target.endsWith(".js") ? readModule(files[target]!) : null);
        const names = other ? other.exports : new Set(plan.files.find((f) => f.path === target)?.exports.map((e) => e.name));
        for (const n of i.names)
          if (!names.has(n) && !other?.star && !other?.error) bad(`line ${i.line}: ${target} has no export "${n}".`);
        notePlanned(target, i.names);
      }
    }
  } else if (path.endsWith(".py")) {
    const scan = scanPython(src);
    if (scan.error) bad(scan.error);
    for (const c of scan.comments) placeholder(c.line, c.text);
    const defines = pyDefines(scan.code);
    missingExports((n) => defines.has(n));
    for (const i of pyImports(scan.code)) {
      if (/^\.+$/.test(i.module)) {
        // "from . import store" names modules
        for (const n of i.names ?? []) {
          const sibling = pyModulePath(path, i.module + n, known);
          if (sibling) deps.push(sibling);
          else bad(`line ${i.line}: there is no project file for "from ${i.module} import ${n}".`);
        }
        continue;
      }
      const target = pyModulePath(path, i.module, known);
      if (target) {
        deps.push(target);
        if (!i.names) continue;
        const other = files[target];
        const names = other !== undefined ? pyDefines(scanPython(other).code) : new Set(plan.files.find((f) => f.path === target)?.exports.map((e) => e.name));
        for (const n of i.names)
          if (n !== "*" && !names.has(n) && !known.has(`${target.replace(/(\/__init__)?\.py$/, "")}/${n}.py`)) bad(`line ${i.line}: ${target} does not define "${n}".`);
        notePlanned(target, i.names);
      } else if (!STDLIB.has(i.module.split(".")[0]!) && ![...known].some((p) => p.startsWith(`${i.module.split(".")[0]}/`)))
        bad(`line ${i.line}: "${i.module}" is neither in the standard library nor a project file.`);
    }
    if (path === "main.py" && !/^if[ \t]+__name__/m.test(scan.code)) notes.push('main.py has no `if __name__ == "__main__":` block.');
  } else if (path.endsWith(".html") || path.endsWith(".svg")) {
    for (const m of src.matchAll(/<!--([\s\S]*?)-->/g)) placeholder(lineOf(src, m.index), m[1]!);
    const html = blankComments(src, /<!--[\s\S]*?-->/g);
    const scripts: { src: string; module: boolean }[] = [];
    let styled = false;
    // script and style bodies are not markup
    const markupOnly = html.replace(/(<(script|style)\b[^>]*>)([\s\S]*?)(?=<\/\2)/gi, (_m, open: string, _n, body: string) => open + body.replace(/[^\n]/g, " "));
    for (const tag of markupOnly.matchAll(/<([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'"<>])*)>/g)) {
      const name = tag[1]!.toLowerCase();
      const attrs = new Map([...tag[2]!.matchAll(/([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)].map((a) => [a[1]!.toLowerCase(), a[2] ?? a[3] ?? a[4] ?? ""]));
      const line = lineOf(html, tag.index);
      const refs = [attrs.get("src"), attrs.get("srcset"), attrs.get("poster"), name === "object" ? attrs.get("data") : undefined,
        ["link", "image", "use"].includes(name) ? attrs.get("href") : undefined, ["image", "use"].includes(name) ? attrs.get("xlink:href") : undefined];
      if (refs.some((r) => r !== undefined && REMOTE.test(r))) remote(line);
      if (/url\(\s*["']?(https?:)?\/\//i.test(attrs.get("style") ?? "")) remote(line);
      const ref = (name === "script" ? attrs.get("src") : name === "link" ? attrs.get("href") : undefined)?.split(/[?#]/)[0];
      if (ref && local(ref)) {
        const target = ref.startsWith("/") ? ref.slice(1) : resolvePath(path, ref);
        if (!target || !known.has(target)) bad(`line ${line}: "${ref}" is not a project file.`);
        if (name === "script" && target) scripts.push({ src: target, module: attrs.get("type") === "module" });
        if (name === "link" && target === "styles.css" && /stylesheet/i.test(attrs.get("rel") ?? "")) styled = true;
      }
    }
    for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi))
      if (/url\(\s*["']?\s*(https?:)?\/\/|@import\s+["'](https?:)?\/\//i.test(m[1]!)) remote(lineOf(html, m.index));
    for (const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
      if (!m[1]!.trim() || /type\s*=\s*["']?(application\/(ld\+)?json|importmap)/i.test(m[0])) continue;
      const mod = readModule(m[1]!);
      const line = lineOf(html, m.index);
      if (mod.error) bad(`inline script at line ${line}, ${mod.error}`);
      if (mod.remote.length || mod.imports.some((i) => REMOTE.test(i.source))) remote(line);
    }
    if (path === "index.html") {
      if (!styled) bad('index.html does not load styles.css; add <link rel="stylesheet" href="styles.css">.', "assert");
      const main = scripts.find((s) => s.src === "src/main.js");
      if (!main) bad('index.html does not load src/main.js; add <script type="module" src="src/main.js"></script>.', "assert");
      else if (!main.module) bad('index.html must load src/main.js with type="module".');
    }
  } else if (path.endsWith(".css")) {
    for (const m of src.matchAll(/\/\*([\s\S]*?)\*\//g)) placeholder(lineOf(src, m.index), m[1]!);
    const css = blankComments(src, /\/\*[\s\S]*?\*\//g);
    for (const m of css.matchAll(/url\(\s*["']?\s*(https?:)?\/\/|@import\s+["']\s*(https?:)?\/\//gi)) remote(lineOf(css, m.index));
    if ((css.match(/{/g)?.length ?? 0) > (css.match(/}/g)?.length ?? 0)) bad(`${path} has a "{" that is never closed.`, "assert");
  } else if (path.endsWith(".json")) {
    try {
      JSON.parse(src);
    } catch (e) {
      bad(`${path} is not valid JSON: ${(e as Error).message}`);
    }
  }
  return { issues, notes, deps };
}

function inspectAll(paths: string[], files: FileMap, plan: Plan, kind: Kind) {
  const modules = new Map(Object.keys(files).filter((p) => p.endsWith(".js")).map((p) => [p, readModule(files[p]!)]));
  const all = new Set([...Object.keys(files), ...paths]);
  const results = new Map([...all].map((p) => [p, inspectFile(p, files, plan, kind, modules)]));
  const cycle = findCycle(new Map([...results].map(([p, r]) => [p, r.deps])));
  // Python tolerates some cycles; a browser cycle is just as fragile, so both are reported.
  if (cycle)
    for (const p of new Set(cycle)) results.get(p)!.issues.push({ text: `There is an import cycle: ${cycle.join(" -> ")}.`, cause: "load" });
  return results;
}

export const checkCode: Gates["checkCode"] = (files, written, plan, kind) => {
  const results = inspectAll(written, files, plan, kind);
  const problems: Record<string, string[]> = {};
  const notes: string[] = [];
  const planned = new Set(plan.files.map((f) => f.path));
  for (const path of written) {
    const r = results.get(path)!;
    const texts = r.issues.map((i) => i.text);
    if (!planned.has(path)) texts.unshift(`${path} is not a planned file; do not add files.`);
    if (texts.length) problems[path] = texts;
    notes.push(...r.notes);
  }
  if (plan.files.every((f) => files[f.path] !== undefined)) {
    const all = Object.values(files).join("\n");
    for (const u of plan.ui) if (!new RegExp(`["'\`#=]${u.id}(?![\\w-])`).test(all)) notes.push(`The planned UI id "${u.id}" appears in no file.`);
  }
  return { problems, notes: [...new Set(notes)] };
};

export const inspectWeb: Gates["inspectWeb"] = (files, plan) => {
  const results = inspectAll(plan.files.map((f) => f.path), files, plan, "web");
  return [...results].map(([path, { issues }]): CheckResult => ({
    id: `static:${path}`, layer: "static", name: path, requirement: null,
    status: issues.length ? "fail" : "pass",
    cause: issues.length ? (issues.some((i) => i.cause === "load") ? "load" : "assert") : null,
    detail: issues.map((i) => i.text).join("\n"), file: path,
  }));
};
