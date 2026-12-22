import type { Edit, FileMap, Gates, ParsedRepair } from "../types";
import { cleanPath, lf } from "./shared";

export interface Block { type: "FILE" | "EDIT" | "DISPUTE"; name: string; body: string; ended: boolean; last: boolean }

const HEADER = /^([ \t]*)(?:\*\*)?={2,}[ \t]*(FILE|EDIT|DISPUTE)[ \t]*:[ \t]*(.+?)[ \t]*={2,}(?:\*\*)?[ \t]*$/i;
const END = /^[ \t]*(?:\*\*)?={2,}[ \t]*END[ \t_]*(?:OF[ \t]+)?(FILE|EDIT|DISPUTE)\b[^=]*={2,}(?:\*\*)?[ \t]*$/i;
export const SEARCH = /^<{5,9}[ \t]*SEARCH[ \t]*$/;
export const DIVIDER = /^={5,9}[ \t]*$/;
export const REPLACE = /^>{5,9}[ \t]*REPLACE[ \t]*$/;

const blockName = (type: string, raw: string) => {
  const name = raw.replace(/^[`'"<\[]+|[`'">\]]+$/g, "").trim();
  return type === "DISPUTE" ? name : cleanPath(name);
};

/** An unclosed template literal or docstring means a marker line is part of the file. */
function insideString(body: string[]): boolean {
  const text = body.filter((l) => !/^\s*```/.test(l)).join("\n");
  const odd = (re: RegExp) => (text.match(re)?.length ?? 0) % 2 === 1;
  return odd(/(?<!\\)`/g) || odd(/"""/g);
}

/**
 * Splits a reply into marked blocks. A file may itself mention markers, so a header only starts a new
 * block when it plausibly is one, and a block ends at the last end marker before the next header.
 */
export function splitBlocks(raw: string, expected: string[] = []): Block[] {
  const lines = lf(raw).split("\n");
  const starts: { at: number; type: Block["type"]; name: string }[] = [];
  let indent = Infinity;
  let ended = false;
  let inSearch = false;
  lines.forEach((line, at) => {
    if (inSearch) {
      if (REPLACE.test(line)) inSearch = false;
      return;
    }
    const open = starts[starts.length - 1];
    if (open?.type === "EDIT" && SEARCH.test(line)) return void (inSearch = true);
    if (open && END.exec(line)?.[1]!.toUpperCase() === open.type) return void (ended = true);
    const m = HEADER.exec(line);
    if (!m) return;
    const type = m[2]!.toUpperCase() as Block["type"];
    const name = blockName(type, m[3]!);
    if (open) {
      if (m[1]!.length > indent || (name === open.name && type === open.type && !ended)) return;
      if (!expected.includes(name)) {
        // An unasked-for path is a new block only if it cannot be read as part of the open file.
        if (insideString(lines.slice(open.at + 1, at))) return;
        if (expected.length && !(ended && /^\s*$|^\s*```|={2,}\s*END/.test(lines[at - 1]!))) return;
      }
    } else indent = m[1]!.length;
    starts.push({ at, type, name });
    ended = false;
  });

  return starts.map(({ at, type, name }, i) => {
    let body = lines.slice(at + 1, starts[i + 1]?.at ?? lines.length);
    let end = -1;
    for (let j = body.length - 1; j >= 0 && end < 0; j--) if (END.exec(body[j]!)?.[1]!.toUpperCase() === type) end = j;
    if (end >= 0) body = body.slice(0, end);
    return { type, name, body: body.join("\n"), ended: end >= 0, last: i === starts.length - 1 };
  });
}

/** Trims blank edges and an inner code fence, and ends the file with one newline. */
function fileText(body: string): string {
  let lines = body.replace(/^(\s*\n)+/, "").replace(/\s+$/, "").split("\n");
  if (/^\s*```[\w+.-]*\s*$/.test(lines[0]!)) {
    lines = lines.slice(1);
    if (/^\s*```\s*$/.test(lines[lines.length - 1] ?? "")) lines.pop();
  }
  return lines.length ? `${lines.join("\n")}\n` : "";
}

/** Maps a marker's path onto an expected one when the model shortened or re-cased it. */
function match(name: string, expected: string[]): string | null {
  if (!expected.length || expected.includes(name)) return name;
  const near = expected.filter((p) => p.toLowerCase() === name.toLowerCase() || p.endsWith(`/${name}`));
  return near.length === 1 ? near[0]! : null;
}

export const parseFiles: Gates["parseFiles"] = (raw, expected) => {
  const files: FileMap = {};
  const cut = new Set<string>();
  const blocks = splitBlocks(raw, expected).filter((b) => b.type === "FILE");
  for (const b of blocks) {
    const path = match(b.name, expected);
    if (path === null) continue;
    if (!b.ended && b.last) cut.add(path);
    else {
      files[path] = fileText(b.body);
      cut.delete(path);
    }
  }
  // One file asked for and only a code block back: that is the file.
  const fenced = /^\s*```[\w+.-]*\n([\s\S]*?)\n```\s*$/.exec(lf(raw));
  if (!blocks.length && expected.length === 1 && fenced) files[expected[0]!] = fileText(fenced[1]!);
  const truncated = [...cut].filter((p) => files[p] === undefined);
  const problems = truncated.map((p) => `${p} was cut off (no "=== END FILE ===" line); send the whole file again.`);
  for (const p of expected)
    if (files[p] === undefined && !truncated.includes(p))
      problems.push(`${p} was not returned; send it between "=== FILE: ${p} ===" and "=== END FILE ===".`);
  if (!expected.length && !Object.keys(files).length && !truncated.length) problems.push('No "=== FILE: path ===" blocks were found.');
  return { files, truncated, problems };
};

export const parseRepair: Gates["parseRepair"] = (raw) => {
  const out: ParsedRepair = { rootCause: "", files: {}, edits: [], disputes: [], truncated: [], problems: [] };
  out.rootCause = /^[ \t*#]*ROOT[ _]CAUSE[ \t*]*:[ \t*]*(.*)$/im.exec(lf(raw))?.[1]?.trim() ?? "";
  const blocks = splitBlocks(raw);
  for (const b of blocks) {
    if (b.type === "FILE") {
      if (!b.ended && b.last) out.truncated.push(b.name);
      else out.files[b.name] = fileText(b.body);
    } else if (b.type === "DISPUTE") {
      out.disputes.push({ checkId: b.name, claim: b.body.trim() });
    } else {
      let part: "search" | "replace" | null = null;
      let search: string[] = [];
      let replace: string[] = [];
      let pairs = 0;
      for (const line of b.body.split("\n")) {
        if (part === null && SEARCH.test(line)) (part = "search"), (search = []), (replace = []);
        else if (part === "search" && DIVIDER.test(line)) part = "replace";
        else if (part === "replace" && REPLACE.test(line)) {
          out.edits.push({ path: b.name, search: search.join("\n"), replace: replace.join("\n") });
          part = null;
          pairs++;
        } else if (part === "search") search.push(line);
        else if (part === "replace") replace.push(line);
      }
      if (part) out.truncated.push(b.name);
      else if (!pairs) out.problems.push(`The EDIT block for ${b.name} has no "<<<<<<< SEARCH / ======= / >>>>>>> REPLACE" section.`);
    }
  }
  for (const p of out.truncated) out.problems.push(`The block for ${p} was cut off; send it again in full.`);
  if (!blocks.length) out.problems.push("The reply has no FILE, EDIT or DISPUTE block.");
  return out;
};

const indentOf = (s: string) => /^[ \t]*/.exec(s)![0];

/** Exact match first, then line by line ignoring indentation and trailing space. Returns the match count. */
function applyEdit(text: string, edit: Edit): { text: string; count: number } {
  const exact = text.split(edit.search);
  if (exact.length === 2) return { text: exact.join(edit.replace), count: 1 };
  if (exact.length > 2) return { text, count: exact.length - 1 };
  const lines = text.split("\n");
  const want = edit.search.split("\n").map((l) => l.trim());
  while (want.length && !want[want.length - 1]) want.pop();
  const hits: number[] = [];
  for (let i = 0; want.length && i + want.length <= lines.length; i++)
    if (want.every((w, j) => lines[i + j]!.trim() === w)) hits.push(i);
  if (hits.length !== 1) return { text, count: hits.length };
  const at = hits[0]!;
  const first = edit.search.split("\n").findIndex((l) => l.trim());
  const have = indentOf(lines[at + Math.max(first, 0)]!);
  const had = indentOf(edit.search.split("\n")[Math.max(first, 0)]!);
  const replacement = edit.replace === "" ? [] : edit.replace.split("\n").map((l) => (l.trim() && l.startsWith(had) ? have + l.slice(had.length) : l));
  lines.splice(at, want.length, ...replacement);
  return { text: lines.join("\n"), count: 1 };
}

export const applyRepair: Gates["applyRepair"] = (files, repair, plan) => {
  const out: FileMap = { ...files };
  const problems: string[] = [];
  const planned = plan.files.map((f) => f.path);
  const resolve = (name: string) => {
    const path = match(cleanPath(name), planned);
    if (path === null || !planned.includes(path)) problems.push(`${name} is not a planned file, so it was ignored. Change only: ${planned.join(", ")}.`);
    else return path;
    return null;
  };
  for (const [name, text] of Object.entries(repair.files)) {
    const path = resolve(name);
    if (path) out[path] = text;
  }
  for (const edit of repair.edits) {
    const path = resolve(edit.path);
    if (!path) continue;
    const first = edit.search.split("\n").find((l) => l.trim())?.trim() ?? "";
    const current = out[path];
    if (current === undefined) problems.push(`${path} does not exist yet; send it as a whole FILE block.`);
    else if (!first) problems.push(`${path}: a SEARCH section is empty; quote the lines to replace.`);
    else {
      const r = applyEdit(current, edit);
      if (r.count === 1) out[path] = r.text;
      else problems.push(`${path}: the SEARCH starting "${first}" ${r.count ? `matches ${r.count} places; include more lines` : "matches nothing; copy the lines exactly"}.`);
    }
  }
  return { files: out, problems };
};
