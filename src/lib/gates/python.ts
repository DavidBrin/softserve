/** A text-level look at python: enough to check names, imports and obvious truncation without a parser. */
export interface PyScan {
  /** the source with comments removed and string contents blanked, line structure kept */
  code: string;
  comments: { line: number; text: string }[];
  error: string | null;
}

export function scanPython(src: string): PyScan {
  let code = "";
  let error: string | null = null;
  let line = 1;
  const comments: PyScan["comments"] = [];
  const open: { c: string; line: number }[] = [];
  const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (c === "#") {
      const end = src.indexOf("\n", i);
      const stop = end < 0 ? src.length : end;
      comments.push({ line, text: src.slice(i + 1, stop) });
      i = stop - 1;
    } else if (c === '"' || c === "'") {
      const q = src.startsWith(c.repeat(3), i) ? c.repeat(3) : c;
      const startLine = line;
      let j = i + q.length;
      let closed = false;
      code += q;
      for (; j < src.length; j++) {
        if (src[j] === "\\") {
          if (src[j + 1] === "\n") (code += "\n"), line++;
          j++;
        } else if (src.startsWith(q, j)) {
          closed = true;
          break;
        } else if (src[j] === "\n") {
          if (q.length === 1) break;
          code += "\n";
          line++;
        }
      }
      if (!closed) error ??= `line ${startLine}: string is never closed`;
      code += closed ? q : "";
      i = closed ? j + q.length - 1 : j - 1;
    } else {
      code += c;
      if (c === "\n") line++;
      else if ("([{".includes(c)) open.push({ c, line });
      else if (pairs[c] && open.pop()?.c !== pairs[c]) error ??= `line ${line}: unmatched bracket "${c}"`;
    }
  }
  const last = open.pop();
  if (last) error ??= `line ${last.line}: bracket "${last.c}" is never closed`;
  return { code, comments, error };
}

export interface PyImport { line: number; module: string; names: string[] | null } // null: "import x"

export function pyImports(code: string): PyImport[] {
  const out: PyImport[] = [];
  const re = /^[ \t]*(?:from[ \t]+([.\w]+)[ \t]+import[ \t]*(\([^)]*\)|[^\n#;]+)|import[ \t]+([^\n#;]+))/gm;
  const names = (s: string) => s.replace(/[()\\]/g, "").split(",").map((x) => x.trim().split(/\s+as\s+/)[0]!).filter(Boolean);
  for (const m of code.matchAll(re)) {
    const line = code.slice(0, m.index).split("\n").length;
    if (m[1]) out.push({ line, module: m[1], names: names(m[2]!) });
    else for (const module of names(m[3]!)) out.push({ line, module, names: null });
  }
  return out;
}

/** Names bound at the top level of a module. */
export function pyDefines(code: string): Set<string> {
  const out = new Set<string>();
  for (const m of code.matchAll(/^(?:async[ \t]+)?(?:def|class)[ \t]+(\w+)|^(\w+)[ \t]*(?::[^=\n]+)?=(?!=)/gm)) out.add((m[1] ?? m[2])!);
  for (const m of code.matchAll(/^(\w+(?:[ \t]*,[ \t]*\w+)+)[ \t]*=(?!=)/gm)) for (const n of m[1]!.split(",")) out.add(n.trim());
  for (const i of pyImports(code.replace(/^[ \t]+.*$/gm, ""))) for (const n of i.names ?? []) out.add(n);
  return out;
}

/** "a.b" or ".b" to the project file it names, if any. */
export function pyModulePath(from: string, module: string, paths: Set<string>): string | null {
  const dots = module.match(/^\.*/)![0].length;
  const rest = module.slice(dots).replace(/\./g, "/");
  const base = dots ? from.split("/").slice(0, -dots) : [];
  const stem = [...base, rest].filter(Boolean).join("/");
  return [`${stem}.py`, `${stem}/__init__.py`].find((p) => paths.has(p)) ?? null;
}
