export type TokenClass = "comment" | "string" | "keyword" | "number" | "name" | "";
export interface Token { text: string; kind: TokenClass }

const JS = "as async await break case catch class const continue default delete do else export extends false finally for from function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield";
const PY = "and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return self True try while with yield";
const word = (list: string) => `\\b(?:${list.split(" ").join("|")})\\b`;
const NUMBER = "\\b\\d[\\d_.]*(?:e[+-]?\\d+)?\\b";
const QUOTED = `"(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*'`;

/** Groups, in order: comment, string, keyword, number, name. */
const rules: Record<string, RegExp> = {
  js: new RegExp(`(//[^\\n]*|/\\*[\\s\\S]*?\\*/)|(\`(?:[^\`\\\\]|\\\\.)*\`|${QUOTED})|(${word(JS)})|(${NUMBER})|(\\b[A-Za-z_$][\\w$]*(?=\\())`, "g"),
  py: new RegExp(`(#[^\\n]*)|("""[\\s\\S]*?"""|'''[\\s\\S]*?'''|${QUOTED})|(${word(PY)})|(${NUMBER})|(\\b[A-Za-z_]\\w*(?=\\())`, "g"),
  css: new RegExp(`(/\\*[\\s\\S]*?\\*/)|(${QUOTED})|(@[\\w-]+)|(#[\\da-fA-F]{3,8}\\b|-?\\b\\d[\\d.]*(?:%|[a-z]+)?)|([\\w-]+(?=\\s*:[^{}]*[;}]))`, "g"),
  html: new RegExp(`(<!--[\\s\\S]*?-->)|(${QUOTED})|(</?[A-Za-z][\\w-]*|/?>|<!doctype)|($^)|([\\w-]+(?==))`, "gi"),
  json: new RegExp(`($^)|("(?:[^"\\\\]|\\\\.)*"(?!\\s*:))|(\\b(?:true|false|null)\\b)|(-?${NUMBER})|("(?:[^"\\\\]|\\\\.)*"(?=\\s*:))`, "g"),
  md: /($^)|(`[^`\n]+`)|(^#{1,6} [^\n]*)|($^)|($^)/gm,
};
const byExtension: Record<string, string> = { js: "js", mjs: "js", py: "py", css: "css", html: "html", svg: "html", json: "json", md: "md" };
const kinds: TokenClass[] = ["comment", "string", "keyword", "number", "name"];

export function highlight(path: string, code: string): Token[] {
  const rule = rules[byExtension[path.split(".").pop()?.toLowerCase() ?? ""] ?? ""];
  if (!rule) return [{ text: code, kind: "" }];
  const out: Token[] = [];
  let at = 0;
  for (const m of code.matchAll(rule)) {
    if (!m[0]) continue;
    if (m.index > at) out.push({ text: code.slice(at, m.index), kind: "" });
    out.push({ text: m[0], kind: kinds[m.slice(1).findIndex((g) => g !== undefined)] ?? "" });
    at = m.index + m[0].length;
  }
  if (at < code.length) out.push({ text: code.slice(at), kind: "" });
  return out;
}
