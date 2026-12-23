import type { FileMap } from "@/lib/types";
import { dataUrl, extension, graphProblems, parse, resolvePath, transform, withName, type Problem } from "./modules";

/* Turns a project folder into one HTML document. String work only, so packaging can use it outside a browser. */

const ATTRS = `(?:[^>"']|"[^"]*"|'[^']*')*`;
const TOKENS = new RegExp(`<!--[\\s\\S]*?-->|<(script|style|textarea|title)\\b(${ATTRS})>([\\s\\S]*?)<\\/\\1\\s*>|<([a-zA-Z][^\\s/>]*)(${ATTRS})>`, "gi");
const attribute = (name: string) => new RegExp(`(\\s${name}\\s*=\\s*)("([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i");
function read(attrs: string, name: string): string | null {
  const m = attribute(name).exec(attrs);
  return m ? m[3] ?? m[4] ?? m[5] ?? "" : null;
}
const swapAttr = (attrs: string, name: string, value: string) => attrs.replace(attribute(name), (_, lead: string) => `${lead}"${value}"`);

export interface Page {
  html: (head: string) => string;
  /** Things that stop the app from starting, or a downloaded copy from working. */
  problems: Problem[];
  /** True when a module could never run, so interacting with the page is pointless. */
  broken: boolean;
  /** Guarded pages only: module code by path, for the frame to load itself. */
  modules: FileMap;
}

export function buildPage(files: FileMap, o: { guard: boolean; title?: string }): Page {
  const problems: Problem[] = [];
  const source = files["index.html"];
  if (source === undefined) problems.push({ file: "index.html", line: null, message: "does not exist" });
  const html = source ?? "<!doctype html><html><head></head><body></body></html>";
  const lineAt = (index: number) => html.slice(0, index).split("\n").length;

  const asset = (from: string, ref: string, inHtml = true): string | null => {
    const path = resolvePath(from, ref, inHtml);
    if (!path || files[path] === undefined || extension(path) === "html") return null;
    return url(path);
  };
  const svg = (ref: string) => /\.svg$/i.test(ref) ? asset("index.html", ref) : null;
  const css = (text: string, from: string) => text.replace(/url\(\s*("[^"]*"|'[^']*'|[^)"']*)\s*\)/gi, (all, ref: string) => {
    const found = asset(from, ref.replace(/^["']|["']$/g, ""));
    return found ? `url("${found}")` : all;
  });
  const js = (path: string, text: string, module: boolean) =>
    transform(path, text, { guard: o.guard, module, asset: svg, specifier: (_, p) => p && files[p] !== undefined ? `ss:/${p}` : null });
  const urls = new Map<string, string>();
  function url(path: string, module = true): string {
    const key = `${module}${path}`;
    let made = urls.get(key);
    if (!made) {
      const text = files[path]!, ext = extension(path);
      made = dataUrl(path, ext === "js" ? withName(path, js(path, text, module)) : ext === "css" ? css(text, path) : text);
      urls.set(key, made);
    }
    return made;
  }

  let inlineCount = 0;
  const entries: string[] = [], inline: FileMap = {};
  let broken = false, scripts = 0, styled = false, titled = false, headAt = -1, afterDoctype = 0;
  const body = html.replace(TOKENS, (all: string, raw: string | undefined, rawAttrs: string, text: string, tag: string | undefined, attrs: string, index: number) => {
    if (all.startsWith("<!--")) return all;
    const name = (raw ?? tag)!.toLowerCase();
    if (name === "title") { titled = true; return all; }
    if (name === "textarea" || (tag && (name === "script" || name === "style"))) return all; // plain text, or never closed
    if (name === "style") { styled = true; return `<style${rawAttrs}>${css(text, "index.html")}</style>`; }
    if (name === "script") {
      const type = (read(rawAttrs, "type") ?? "").trim().toLowerCase(), src = read(rawAttrs, "src"), module = type === "module";
      if (type && !module && !/javascript|ecmascript/.test(type)) return all; // data blocks, templates
      if (src !== null) {
        const path = resolvePath("index.html", src, true);
        if (!path) return all; // remote: the policy blocks it and the static checks report it
        if (files[path] === undefined) { problems.push({ file: "index.html", line: lineAt(index), message: `loads ${src}, which does not exist` }); return ""; }
        scripts++;
        if (module) entries.push(path);
        else {
          const parsed = parse(path, files[path], false);
          if (parsed.error) broken = true;
          if (parsed.error) problems.push({ ...parsed.error, message: parse(path, files[path]).error ? parsed.error.message : `is loaded from index.html without type="module", but it uses import or export` });
        }
        if (module && o.guard) return `<script${rawAttrs.replace(attribute("src"), "")}>import ${inScript(`ss:/${path}`)}</script>`;
        return `<script${swapAttr(rawAttrs, "src", url(path, module))}></script>`;
      }
      if (!text.trim()) return all;
      const path = `index.html inline script ${++inlineCount}`;
      if (module) { inline[path] = text; entries.push(path); }
      else { const e = parse(path, text, false).error; if (e) problems.push(e); }
      if (text.includes("src/main.js")) scripts++;
      return `<script${rawAttrs}>${js(path, text, module)}</script>`;
    }
    if (name === "meta" && /content-security-policy/i.test(read(attrs, "http-equiv") ?? "")) return ""; // would block the data URLs
    if (name === "link" && /\bstylesheet\b/i.test(read(attrs, "rel") ?? "")) {
      const href = read(attrs, "href") ?? "", path = resolvePath("index.html", href, true);
      if (path && files[path] === undefined) problems.push({ file: "index.html", line: lineAt(index), message: `links ${href}, which does not exist` });
      else if (path) styled = true;
    }
    if (tag) for (const key of ["src", "href", "poster", "data"]) {
      if (name === "a" && key === "href") continue;
      const value = read(attrs, key), found = value ? asset("index.html", value) : null;
      if (found) return `<${tag}${swapAttr(attrs, key, found)}>`;
    }
    return all;
  });

  const loads = graphProblems({ ...files, ...inline }, entries);
  if (loads.length) broken = true;
  problems.push(...loads);
  if (source !== undefined && !scripts && files["src/main.js"]?.trim())
    problems.push({ file: "index.html", line: null, message: `never loads src/main.js. Add <script type="module" src="src/main.js"></script>` });
  if (source !== undefined && !styled && files["styles.css"]?.trim())
    problems.push({ file: "index.html", line: null, message: `never loads styles.css. Add <link rel="stylesheet" href="styles.css">` });

  // Our own head goes first: after <head>, else after <html> or the doctype.
  TOKENS.lastIndex = 0;
  for (let m; (m = TOKENS.exec(body)); ) {
    const name = (m[1] ?? m[4] ?? "").toLowerCase();
    if (name === "html") afterDoctype = m.index + m[0].length;
    else if (name) { if (name === "head") headAt = m.index + m[0].length; break; }
  }
  if (!afterDoctype) afterDoctype = /^\s*(<!--[\s\S]*?-->\s*)*<!doctype[^>]*>/i.exec(body)?.[0].length ?? 0;
  const at = headAt >= 0 ? headAt : afterDoctype;

  const modules = Object.keys(files).filter((p) => /\.(js|json)$/.test(p));
  // Guarded pages build this map themselves from blobs, because WebKit hides the text of errors thrown by data: scripts.
  const map = modules.length && !o.guard ? `<script type="importmap">${inScript({ imports: Object.fromEntries(modules.map((p) => [`ss:/${p}`, url(p)])) })}</script>` : "";
  // Projects that read their own .json or .svg with fetch() work from a server; make that work here too.
  const readable = Object.keys(files).filter((p) => /\.(json|svg)$/.test(p));
  const local = readable.length && Object.entries(files).some(([p, t]) => p.endsWith(".js") && /\bfetch\s*\(/.test(t))
    ? `<script>(()=>{const f=${inScript(Object.fromEntries(readable.map((p) => [p, files[p]])))},real=window.fetch;window.fetch=(u,o)=>{const p=String(u&&u.url||u).replace(/^(\\.?\\/)+/,"").replace(/[?#].*$/,"");return Object.hasOwn(f,p)?Promise.resolve(new Response(f[p],{headers:{"content-type":p.endsWith("svg")?"image/svg+xml":"application/json"}})):real.call(window,u,o)}})()</script>` : "";
  const title = o.title && !titled ? `<title>${o.title.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</title>` : "";
  const charset = `<meta charset="utf-8">`;
  const before = (/^\s*(<!--[\s\S]*?-->\s*)*<!doctype/i.test(body) ? "" : "<!doctype html>") + body.slice(0, at), after = body.slice(at);
  return { html: (head) => before + charset + head + map + local + title + after, problems, broken, modules: o.guard ? Object.fromEntries(modules.map((p) => [p, p.endsWith(".js") ? js(p, files[p]!, true) : files[p]!])) : {} };
}

/** JSON that cannot end or confuse the script element around it. */
export const inScript = (value: unknown) =>
  JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

/** One HTML file that works by double-click: no guards, no stand-ins, real storage. */
export function singleFile(files: FileMap, title: string): string {
  return buildPage(files, { guard: false, title }).html("");
}
