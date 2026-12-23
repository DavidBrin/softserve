import * as acorn from "acorn";
import type { FileMap } from "@/lib/types";

/* Reading, checking and rewriting ES modules. Pure string work: runs in Node and in the browser. */

type Node = any; // acorn nodes are walked generically

export interface Problem { file: string; line: number | null; message: string }
interface ImportRef { spec: string; path: string | null; names: string[]; json: boolean; line: number; start: number; end: number; dynamic: boolean }
interface Parsed { ast: Node; error: Problem | null; imports: ImportRef[]; exports: Set<string>; stars: string[] }

/** Project path for a reference made inside `from`, or null when it points outside the project. */
export function resolvePath(from: string, ref: string, html = false): string | null {
  const clean = ref.trim().replace(/[?#].*$/s, "");
  if (!clean || /^[a-z][a-z0-9+.-]*:/i.test(clean) || clean.startsWith("//")) return null;
  if (!html && !/^(\.{0,2}\/)/.test(clean)) return null;
  const parts = clean.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const part of clean.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") { if (!parts.length) return null; parts.pop(); } else parts.push(part);
  }
  return parts.join("/") || null;
}

export function children(node: Node): Node[] {
  const out: Node[] = [];
  for (const key in node) {
    const v = node[key];
    if (Array.isArray(v)) { for (const x of v) if (x && typeof x.type === "string") out.push(x); }
    else if (v && typeof v === "object" && typeof v.type === "string") out.push(v);
  }
  return out;
}

const cache = new Map<string, Parsed>();
export function parse(path: string, source: string, module = true): Parsed {
  const key = `${module}|${path}|${source}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const result = parseFresh(path, source, module);
  if (cache.size > 200) cache.clear();
  cache.set(key, result);
  return result;
}

function parseFresh(path: string, source: string, module: boolean): Parsed {
  const out: Parsed = { ast: null, error: null, imports: [], exports: new Set(), stars: [] };
  try {
    out.ast = acorn.parse(source, { ecmaVersion: "latest", sourceType: module ? "module" : "script", locations: true, allowHashBang: true });
  } catch (e) {
    const err = e as { message: string; loc?: { line: number } };
    out.error = { file: path, line: err.loc?.line ?? null, message: `SyntaxError: ${err.message.replace(/ \(\d+:\d+\)$/, "")}` };
    return out;
  }
  const nameOf = (n: Node): string => n.type === "Identifier" ? n.name : String(n.value);
  const add = (source: Node, names: string[], attributes: Node[], dynamic = false) => out.imports.push({
    spec: source.value, path: resolvePath(path, source.value), names, dynamic,
    json: (attributes ?? []).some((a: Node) => nameOf(a.key) === "type" && a.value.value === "json"),
    line: source.loc.start.line, start: source.start, end: source.end,
  });
  const pattern = (n: Node): void => {
    if (!n) return;
    if (n.type === "Identifier") out.exports.add(n.name);
    else if (n.type === "ObjectPattern") n.properties.forEach((p: Node) => pattern(p.type === "RestElement" ? p.argument : p.value));
    else if (n.type === "ArrayPattern") n.elements.forEach(pattern);
    else if (n.type === "AssignmentPattern") pattern(n.left);
    else if (n.type === "RestElement") pattern(n.argument);
  };
  for (const n of out.ast.body) {
    if (n.type === "ImportDeclaration") {
      add(n.source, n.specifiers.flatMap((s: Node) => s.type === "ImportSpecifier" ? [nameOf(s.imported)] : s.type === "ImportDefaultSpecifier" ? ["default"] : []), n.attributes);
    } else if (n.type === "ExportNamedDeclaration") {
      if (n.source) add(n.source, n.specifiers.map((s: Node) => nameOf(s.local)), n.attributes);
      n.specifiers.forEach((s: Node) => out.exports.add(nameOf(s.exported)));
      if (n.declaration?.declarations) n.declaration.declarations.forEach((d: Node) => pattern(d.id));
      else if (n.declaration) out.exports.add(n.declaration.id.name);
    } else if (n.type === "ExportDefaultDeclaration") out.exports.add("default");
    else if (n.type === "ExportAllDeclaration") {
      add(n.source, [], n.attributes);
      if (n.exported) out.exports.add(nameOf(n.exported)); else out.stars.push(n.source.value);
    }
  }
  const walk = (n: Node) => {
    if (n.type === "ImportExpression" && n.source.type === "Literal" && typeof n.source.value === "string") add(n.source, [], [], true);
    children(n).forEach(walk);
  };
  walk(out.ast);
  return out;
}

/** Every name a module exports, following `export *`. */
export function exportsOf(files: FileMap, path: string, seen = new Set<string>()): Set<string> {
  if (seen.has(path) || files[path] === undefined || !path.endsWith(".js")) return new Set();
  seen.add(path);
  const parsed = parse(path, files[path]);
  const names = new Set(parsed.exports);
  for (const spec of parsed.stars) {
    const target = resolvePath(path, spec);
    if (target) for (const n of exportsOf(files, target, seen)) if (n !== "default") names.add(n);
  }
  return names;
}

/** Why one module cannot load: syntax, missing files, missing names. `builtins` maps extra specifiers to their exports. */
export function moduleProblems(files: FileMap, path: string, builtins: Record<string, string[]> = {}): Problem[] {
  const parsed = parse(path, files[path]!);
  if (parsed.error) return [parsed.error];
  const problems: Problem[] = [];
  for (const i of parsed.imports) {
    if (i.dynamic) continue; // fails at run time, where the program may handle it
    const say = (message: string) => problems.push({ file: path, line: i.line, message });
    const known = builtins[i.spec];
    if (known) {
      for (const n of i.names) if (!known.includes(n)) say(`"${n}" is not available from "${i.spec}". Available: ${known.join(", ")}`);
    } else if (!i.path) say(`imports "${i.spec}", which is not a file in this project. Use a relative path such as "./name.js"`);
    else if (files[i.path] === undefined) say(`imports "${i.spec}", but ${i.path} does not exist`);
    else if (i.path.endsWith(".json")) { if (!i.json) say(`imports ${i.path} without \`with { type: "json" }\``); }
    else if (!i.path.endsWith(".js")) say(`imports ${i.path}, which is not a JavaScript module`);
    else if (!parse(i.path, files[i.path]!).error) {
      const names = exportsOf(files, i.path);
      for (const n of i.names) if (!names.has(n)) say(`imports "${n}" from ${i.path}, which does not export it. It exports: ${[...names].join(", ") || "nothing"}`);
    }
  }
  return problems;
}

/** Problems in every module reachable from the entries. */
export function graphProblems(files: FileMap, entries: string[], builtins: Record<string, string[]> = {}): Problem[] {
  const seen = new Set<string>(), problems: Problem[] = [];
  const visit = (path: string) => {
    if (seen.has(path) || files[path] === undefined || /\.(json|svg|css|html|txt)$/.test(path)) return;
    seen.add(path);
    problems.push(...moduleProblems(files, path, builtins));
    for (const i of parse(path, files[path]).imports) if (i.path && !builtins[i.spec]) visit(i.path);
  };
  entries.forEach(visit);
  return problems;
}

/** Thrown-away error text to one line. */
export const problemText = (p: Problem) => `${p.file}${p.line ? ` line ${p.line}` : ""}: ${p.message}`;

/** encodeURIComponent throws on half of a surrogate pair, which a model can produce. */
const encode = (text: string) => encodeURIComponent(text.replace(/\p{Surrogate}/gu, "\uFFFD"));
const MIME: Record<string, string> = { js: "text/javascript", json: "application/json", css: "text/css", svg: "image/svg+xml", txt: "text/plain" };
export const extension = (path: string) => path.slice(path.lastIndexOf(".") + 1).toLowerCase();
/** Scripts carry their name up front: WebKit shows the URL in stack traces and cuts it short. */
export const dataUrl = (path: string, text: string) => `data:${MIME[extension(path)] ?? "text/plain"};charset=utf-8${extension(path) === "js" ? `;ss=${encodeURIComponent(path)}` : ""},${encode(text).replace(/[()'*!~]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase())}`;

export interface TransformOptions {
  guard: boolean;
  module?: boolean;
  /** New specifier for an import, or null to leave it. */
  specifier?: (spec: string, path: string | null) => string | null;
  /** Data URL for an asset path written as a plain string, e.g. img.src = "logo.svg". */
  asset?: (ref: string) => string | null;
}

/**
 * Adds loop guards and rewrites specifiers without moving any line.
 * Each loop gets its own clock: `{const c=__ss_c("file",line);while(x){__ss_g(c);...}}`.
 * await and yield restart the clocks of the loops around them in the same function.
 */
export function transform(path: string, source: string, o: TransformOptions): string {
  const parsed = parse(path, source, o.module !== false);
  if (parsed.error) return `throw new SyntaxError(${JSON.stringify(problemText(parsed.error))})`;
  const opens = new Map<number, string>(), closes = new Map<number, string>(), swaps = new Map<number, { end: number; text: string }>();
  const open = (at: number, text: string) => { opens.set(at, (opens.get(at) ?? "") + text); };
  const close = (at: number, text: string) => { closes.set(at, (closes.get(at) ?? "") + text); };
  if (o.specifier) for (const i of parsed.imports) {
    const to = o.specifier(i.spec, i.path);
    if (to !== null) swaps.set(i.start, { end: i.end, text: JSON.stringify(to) });
  }
  let count = 0;
  const visit = (n: Node, clocks: string[], label: Node | null): void => {
    if (o.asset && n.type === "Literal" && typeof n.value === "string" && !swaps.has(n.start)) {
      const url = o.asset(n.value);
      if (url) swaps.set(n.start, { end: n.end, text: JSON.stringify(url) });
    }
    if (!o.guard) return children(n).forEach((c) => visit(c, clocks, null));
    if (/Function|^StaticBlock$|^PropertyDefinition$/.test(n.type)) return children(n).forEach((c) => visit(c, [], null));
    if (n.type === "LabeledStatement") { visit(n.label, clocks, null); return visit(n.body, clocks, label ?? n); }
    if (/^(For|ForIn|ForOf|While|DoWhile)Statement$/.test(n.type)) {
      const clock = `__ss$${++count}`, all = [...clocks, clock], outer = label ?? n;
      open(outer.start, `{const ${clock}=__ss_c(${JSON.stringify(path)},${n.loc.start.line});`);
      const tick = n.await ? `__ss_r(0,${all.join(",")});` : `__ss_g(${clock});`;
      const block = n.body.type === "BlockStatement";
      open(block ? n.body.start + 1 : n.body.start, block ? tick : `{${tick}`);
      children(n).forEach((c) => visit(c, all, null));
      if (!block) close(n.body.end, "}");
      close(outer.end, "}");
      return;
    }
    if ((n.type === "AwaitExpression" || n.type === "YieldExpression") && clocks.length) {
      open(n.start, "__ss_r(");
      children(n).forEach((c) => visit(c, clocks, null));
      return close(n.end, `,${clocks.join(",")})`);
    }
    children(n).forEach((c) => visit(c, clocks, null));
  };
  visit(parsed.ast, [], null);
  let out = "", at = 0;
  for (const p of [...new Set([...opens.keys(), ...closes.keys(), ...swaps.keys()])].sort((a, b) => a - b)) {
    out += source.slice(at, p) + (closes.get(p) ?? "") + (opens.get(p) ?? "");
    at = p;
    const swap = swaps.get(p);
    if (swap) { out += swap.text; at = swap.end; }
  }
  return out + source.slice(at);
}

export const withName = (path: string, code: string) => `${code}\n//# sourceURL=ss:///${path}`;

/** One self-contained module URL for a worker, where import maps do not apply. Null with a circular import. */
export function nestedUrl(files: FileMap, entry: string, builtins: Record<string, string>): { url: string } | { cycle: string[] } {
  const done = new Map<string, string>(), stack: string[] = [];
  let cycle: string[] | null = null;
  const build = (path: string): string => {
    const ready = done.get(path);
    if (ready) return ready;
    if (stack.includes(path)) { cycle ??= [...stack.slice(stack.indexOf(path)), path]; return "data:text/javascript,"; }
    stack.push(path);
    const code = path.endsWith(".js")
      ? withName(path, transform(path, files[path]!, { guard: true, specifier: (spec, p) => builtins[spec] ?? (p && files[p] !== undefined ? build(p) : null) }))
      : files[path]!;
    stack.pop();
    const url = dataUrl(path, code);
    done.set(path, url);
    return url;
  };
  const url = build(entry);
  return cycle ? { cycle } : { url };
}
