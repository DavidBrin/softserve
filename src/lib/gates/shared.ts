import type { Gate, Kind } from "../types";

export const lf = (s: string) => s.replace(/\r\n?/g, "\n");
export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
export const fail = <T>(problems: string[], notes: string[] = []): Gate<T> => ({ value: null, problems, notes });
export const unfence = (s: string) => s.replace(/^\s*```[^\n]*\n/, "").replace(/\n```\s*$/, "");

/** Fixes the two JSON slips models make: trailing commas and raw control characters inside strings. */
function sanitize(s: string): string {
  let out = "";
  let inString = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (inString) {
      if (c === "\\") out += c + (s[++i] ?? "");
      else if (c === "\n") out += "\\n";
      else if (c === "\t") out += "\\t";
      else if (c === "\r") continue;
      else {
        if (c === '"') inString = false;
        out += c;
      }
    } else if (c === "," && /^\s*[}\]]/.test(s.slice(i + 1, i + 200))) continue;
    else {
      if (c === '"') inString = true;
      out += c;
    }
  }
  return out;
}

/** One JSON object or array, with any surrounding fence or prose ignored. */
export function readJson(raw: string): { value: unknown } | { error: string } {
  const text = unfence(lf(raw).trim());
  const start = text.search(/[{[]/);
  const end = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
  const body = start >= 0 && end > start ? text.slice(start, end + 1) : text;
  for (const candidate of [body, sanitize(body)]) {
    try {
      return { value: JSON.parse(candidate) };
    } catch {
      /* try the next one */
    }
  }
  try {
    JSON.parse(sanitize(body));
  } catch (e) {
    return { error: `The reply is not valid JSON (${(e as Error).message}). Reply with one JSON object and nothing else.` };
  }
  return { error: "The reply is not valid JSON." };
}

/** "./src//a.js", "/src/a.js" and "src\\a.js" all mean src/a.js. */
export const cleanPath = (p: string) => p.trim().replace(/\\/g, "/").replace(/\/{2,}/g, "/").replace(/^(\.?\/)+/, "").replace(/\/\.\//g, "/");

export const isSafePath = (p: string) => p.length <= 100 && /^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/.test(p);

export const allowedPath = (p: string, kind: Kind) =>
  kind === "web"
    ? p === "index.html" || p === "styles.css" || /^src\/.+\.js$/.test(p) || /\.(svg|json)$/.test(p)
    : /\.(py|txt|json|csv)$/.test(p);

export const isTestPath = (p: string) => /^tests?\/|\.(test|spec)\.js$|(^|\/)test_[^/]*\.py$/.test(p);

/** Resolves a relative import against the importing file. null when it climbs out of the project. */
export function resolvePath(from: string, spec: string): string | null {
  const out = from.split("/").slice(0, -1);
  for (const part of spec.split("/")) {
    if (part === "..") {
      if (!out.length) return null;
      out.pop();
    } else if (part !== "." && part !== "") out.push(part);
  }
  return out.join("/");
}

/** First cycle in a dependency graph, as a path that ends where it starts. */
export function findCycle(graph: Map<string, string[]>): string[] | null {
  const done = new Set<string>();
  const stack: string[] = [];
  const visit = (node: string): string[] | null => {
    const at = stack.indexOf(node);
    if (at >= 0) return [...stack.slice(at), node];
    if (done.has(node)) return null;
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      const found = visit(next);
      if (found) return found;
    }
    stack.pop();
    done.add(node);
    return null;
  };
  for (const node of graph.keys()) {
    const found = visit(node);
    if (found) return found;
  }
  return null;
}
