import type { Change, FileMap, Gates, PlannedFile, Requirement, Spec } from "../types";
import { checkPlan } from "./plan";
import { isObj, cleanPath, fail, list, readJson, str } from "./shared";
import { normalise, normaliseQuote, PLACEHOLDER } from "./spec";

const MAX_REQUIREMENTS = 20;
/** Edits may grow a project past the 8 files a first version is held to. */
const MAX_FILES = 14;
const FIXED = ["index.html", "styles.css", "src/main.js", "main.py"];
const FIELDS = ["statement", "given", "when", "then"] as const;

/** An entry for a file that exists only has to say what is new, so what it leaves out stays. */
function extend(old: PlannedFile | undefined, item: Record<string, unknown> & { requirements: string[] }): object {
  if (!old) return item;
  const listed = list(item.exports).filter(isObj);
  const names = new Set(listed.map((e) => str(e.name)));
  return {
    ...item, purpose: str(item.purpose) || old.purpose,
    exports: [...old.exports.filter((e) => !names.has(e.name)), ...listed],
    imports: [...old.imports, ...list(item.imports)],
    requirements: [...new Set([...old.requirements, ...item.requirements])],
  };
}

/** Reads the small edit spec and merges it into the spec and plan. What it does not mention stays as it is. */
export const checkChange: Gates["checkChange"] = (raw, request, spec, plan) => {
  const json = readJson(raw);
  if ("error" in json) return fail([json.error]);
  const o = json.value;
  if (!isObj(o)) return fail(["The reply must be one JSON object."]);
  const cannot = str(o.cannot);
  const summary = str(o.summary);
  if (cannot) return { value: { cannot, spec, plan, summary, requirements: [], files: [], removed: [] }, problems: [], notes: [] };

  const problems: string[] = [];
  const notes: string[] = [];
  if (!summary) problems.push('"summary" is missing: say in one or two sentences what changes.');
  const haystack = normalise(request);

  const ids = new Set(spec.requirements.map((r) => r.id));
  let highest = Math.max(0, ...[...ids].map((id) => Number(id.slice(1)) || 0));
  const gone = new Set(list(o.removedRequirements).map((v) => str(v).toUpperCase()).filter((id) => ids.has(id)));
  const renamed = new Map<string, string>();
  const changed = new Map<string, Requirement>();
  for (const item of list(o.requirements)) {
    if (!isObj(item)) continue;
    const given = str(item.id).toUpperCase();
    const id = ids.has(given) && !changed.has(given) ? given : `R${++highest}`;
    if (given && given !== id) renamed.set(given, id);
    const r: Requirement = {
      id, statement: str(item.statement), given: str(item.given), when: str(item.when), then: str(item.then),
      quote: str(item.quote) || null, assumption: str(item.assumption) || null,
    };
    const before = spec.requirements.find((x) => x.id === id);
    if (before && FIELDS.every((k) => normalise(before[k]) === normalise(r[k]))) continue; // sent back unchanged
    gone.delete(id);
    if (!/\bmust\b/i.test(r.statement)) problems.push(`${id}: "statement" must use the word "must" (got "${r.statement}").`);
    for (const k of ["given", "when", "then"] as const) if (!r[k]) problems.push(`${id}: "${k}" is missing.`);
    for (const k of FIELDS) if (PLACEHOLDER.test(r[k])) problems.push(`${id}: "${k}" still has a placeholder. Decide and write it out.`);
    if (r.quote !== null && !(normaliseQuote(r.quote) && haystack.includes(normaliseQuote(r.quote)))) {
      if (r.assumption) r.quote = null;
      else problems.push(`${id}: the quote "${r.quote}" is not in the change request. Copy exact words from it, or set "quote" to null and give an "assumption".`);
    } else if (r.quote !== null) r.assumption = null;
    else if (!r.assumption) problems.push(`${id}: give either a "quote" from the change request or an "assumption".`);
    changed.set(id, r);
  }
  const requirements = [
    ...spec.requirements.filter((r) => !gone.has(r.id)).map((r) => changed.get(r.id) ?? r),
    ...[...changed.values()].filter((r) => !ids.has(r.id)),
  ];
  if (!requirements.length) problems.push("The change removes every requirement. Keep what the program still does.");
  if (requirements.length > MAX_REQUIREMENTS) problems.push(`There would be ${requirements.length} requirements; the limit is ${MAX_REQUIREMENTS}. Merge the new ones into existing ones.`);

  const pairs = list(o.edgeCases).filter(isObj).map((e) => ({ input: str(e.input), expected: str(e.expected) })).filter((e) => e.expected);
  const next: Spec = {
    ...spec, summary: str(o.about) || spec.summary, requirements,
    edgeCases: (Array.isArray(o.edgeCases) ? pairs : spec.edgeCases).slice(0, 40),
    nonGoals: (Array.isArray(o.nonGoals) ? [...new Set(list(o.nonGoals).map(str).filter(Boolean))] : spec.nonGoals).slice(0, 40),
  };

  /* The merged plan goes through the same gate as a first plan. */
  const removed = new Set(list(o.removedFiles).map((p) => cleanPath(str(p))).filter((p) => plan.files.some((f) => f.path === p) && !FIXED.includes(p)));
  const dropped = new Set(list(o.removedExports).map((n) => str(n).replace(/\(.*$/, "")).filter(Boolean));
  /** The old plan without the names and files that go away. */
  const standing = plan.files.map((f) => ({
    ...f, exports: f.exports.filter((e) => !dropped.has(e.name)),
    imports: f.imports.filter((i) => !removed.has(i.from)).map((i) => ({ ...i, names: i.names.filter((n) => !dropped.has(n)) })).filter((i) => i.names.length),
  }));
  const files = new Map<string, unknown>(standing.filter((f) => !removed.has(f.path)).map((f) => [f.path, f]));
  const touched: string[] = [];
  for (const item of list(o.files)) {
    if (!isObj(item)) continue;
    const path = cleanPath(str(item.path));
    removed.delete(path);
    files.set(path, extend(standing.find((f) => f.path === path), {
      ...item, path, requirements: list(item.requirements).map((r) => { const id = str(r).toUpperCase(); return renamed.get(id) ?? id; }),
    }));
    if (!touched.includes(path)) touched.push(path);
  }
  const uiGone = new Set(list(o.removedUi).map((id) => str(id).replace(/^#/, "")));
  const ui = new Map<string, unknown>(plan.ui.filter((u) => !uiGone.has(u.id)).map((u) => [u.id, u]));
  for (const item of list(o.ui)) if (isObj(item)) ui.set(str(item.id).replace(/^#/, ""), item);
  const merged = { ...plan, visualDirection: str(o.visualDirection) || plan.visualDirection, files: [...files.values()], ui: [...ui.values()] };
  const planned = checkPlan(JSON.stringify(merged), next, MAX_FILES);
  problems.push(...planned.problems);
  notes.push(...planned.notes);

  const known = planned.value ? new Set(planned.value.files.map((f) => f.path)) : null;
  const edit = touched.filter((p) => !known || known.has(p));
  if (!edit.length && !removed.size) problems.push('"files" is empty: list every file whose code has to change, and every new file.');
  if (problems.length || !planned.value) return fail(problems, notes);
  const value: Change = {
    cannot: "", summary, plan: planned.value, requirements: [...changed.keys()], files: edit, removed: [...removed],
    spec: { ...next, changes: [...(spec.changes ?? []), { request: request.slice(0, 500), summary }].slice(-20) },
  };
  return { value, problems, notes };
};

/** Adds new checks to kept ones without either replacing the other. */
export const mergeTests: Gates["mergeTests"] = (kept, fresh) => {
  const files: FileMap = { ...kept.files };
  for (const [path, text] of Object.entries(fresh.files)) {
    let free = path;
    for (let n = 2; Object.hasOwn(files, free); n++) free = path.endsWith(".py") ? path.replace(/\.py$/, `_${n}.py`) : path.replace(/\.test\.js$/, `-${n}.test.js`);
    files[free] = text;
  }
  const join = <T extends { name: string }>(old: T[], more: T[]): T[] => {
    const names = new Set(old.map((c) => c.name));
    return [...old, ...more.map((c) => {
      let name = c.name;
      for (let n = 2; names.has(name); n++) name = `${c.name} (${n})`;
      names.add(name);
      return { ...c, name };
    })];
  };
  return { files, ui: join(kept.ui, fresh.ui), cli: join(kept.cli, fresh.cli) };
};
