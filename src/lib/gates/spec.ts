import type { Gates, Kind, Question, Requirement, Spec } from "../types";
import { fail, isObj, list, readJson, str } from "./shared";

export const PLACEHOLDER = /\bTBD\b|\bFIXME\b|\bTODO:/;
const VAGUE = /\b(fast|quickly|easy|easily|intuitive|user[- ]friendly|nice|robust|appropriate(ly)?|etc)\b/i;

export const normalise = (s: string) =>
  s.toLowerCase().replace(/[‘’‚‛′“”„‟″«»"`]/g, "'").replace(/[‐-―−]/g, "-").replace(/…/g, "...").replace(/\s+/g, " ").trim();
export const normaliseQuote = (s: string) => normalise(s).replace(/^['\s]+|['\s.,;:!?-]+$/g, "");

export const slugify = (s: string) =>
  s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40).replace(/^-+|-+$/g, "");

const similar = (a: string, b: string) => {
  const x = new Set(normalise(a).split(" "));
  const y = new Set(normalise(b).split(" "));
  const both = [...x].filter((w) => y.has(w)).length;
  return both / (x.size + y.size - both) > 0.8;
};

export const checkSpec: Gates["checkSpec"] = (raw, request) => {
  const json = readJson(raw);
  if ("error" in json) return fail([json.error]);
  const o = json.value;
  if (!isObj(o)) return fail(["The reply must be one JSON object."]);
  const problems: string[] = [];
  const notes: string[] = [];
  const haystack = normalise(request);

  const title = str(o.title);
  const summary = str(o.summary);
  const kind = str(o.kind).toLowerCase() as Kind;
  if (!title) problems.push('"title" is missing.');
  if (!summary) problems.push('"summary" is missing.');
  if (kind !== "web" && kind !== "python") problems.push('"kind" must be "web" or "python".');

  // Drop exact duplicates, then number what is left; `renamed` keeps mentions elsewhere pointing right.
  const renamed = new Map<string, string>();
  const seen = new Map<string, string>();
  const requirements: Requirement[] = [];
  for (const item of list(o.requirements)) {
    if (!isObj(item)) continue;
    const r = {
      statement: str(item.statement), given: str(item.given), when: str(item.when), then: str(item.then),
      quote: str(item.quote) || null, assumption: str(item.assumption) || null,
    };
    const key = normalise([r.statement, r.given, r.when, r.then].join("|"));
    const oldId = str(item.id).toUpperCase();
    const id = seen.get(key) ?? `R${requirements.length + 1}`;
    if (oldId && !renamed.has(oldId)) renamed.set(oldId, id);
    if (seen.has(key)) continue;
    seen.set(key, id);
    requirements.push({ id, ...r });
  }
  const rename = (s: string) => s.replace(/\bR\d+\b/g, (m) => renamed.get(m) ?? m);

  if (requirements.length < 3 || requirements.length > 8)
    problems.push(`There are ${requirements.length} distinct requirements; write 3 to 8${requirements.length > 8 ? " by merging related ones" : ""}.`);

  for (const r of requirements) {
    r.statement = rename(r.statement);
    r.given = rename(r.given);
    r.when = rename(r.when);
    r.then = rename(r.then);
    r.assumption = r.assumption && rename(r.assumption);
    if (!/\bmust\b/i.test(r.statement)) problems.push(`${r.id}: "statement" must use the word "must" (got "${r.statement}").`);
    for (const k of ["given", "when", "then"] as const) if (!r[k]) problems.push(`${r.id}: "${k}" is missing.`);
    if (r.quote !== null) {
      const q = normaliseQuote(r.quote);
      const found = q !== "" && haystack.includes(q);
      if (found && r.assumption) {
        r.assumption = null;
        notes.push(`${r.id}: kept the quote and dropped the assumption.`);
      } else if (!found && r.assumption) {
        notes.push(`${r.id}: dropped a quote that is not in the request.`);
        r.quote = null;
      } else if (!found)
        problems.push(`${r.id}: the quote "${r.quote}" is not in the request. Copy exact words from the request, or set "quote" to null and give an "assumption".`);
    } else if (!r.assumption) problems.push(`${r.id}: give either a "quote" from the request or an "assumption".`);
    if (VAGUE.test(r.statement)) notes.push(`${r.id}: "${r.statement}" uses a vague word.`);
  }
  requirements.forEach((r, i) => {
    for (const other of requirements.slice(i + 1))
      if (similar(`${r.statement} ${r.then}`, `${other.statement} ${other.then}`)) notes.push(`${r.id} and ${other.id} look nearly the same.`);
  });

  const edgeCases = list(o.edgeCases).filter(isObj)
    .map((e) => ({ input: rename(str(e.input)), expected: rename(str(e.expected)) }))
    .filter((e) => e.expected);
  const nonGoals = [...new Set(list(o.nonGoals).map((g) => rename(str(g))).filter(Boolean))];

  const questions: Question[] = [];
  const ids = new Set<string>();
  for (const item of list(o.questions)) {
    if (questions.length === 3) break;
    if (!isObj(item)) continue;
    const question = rename(str(item.question));
    const options = [...new Set(list(item.options).map((v) => rename(str(v))).filter(Boolean))];
    if (!question || options.length < 2 || questions.some((q) => q.question === question)) {
      notes.push(`Dropped a question without text and two options, or a repeat: "${question}".`);
      continue;
    }
    let id = str(item.id);
    for (let i = questions.length + 1; !id || ids.has(id); i++) id = `q${i}`;
    ids.add(id);
    const index = Math.round(Number(item.defaultIndex ?? 0)) || 0;
    questions.push({ id, question, why: rename(str(item.why)), options, defaultIndex: Math.min(Math.max(index, 0), options.length - 1) });
  }

  const spec: Spec = {
    title, slug: slugify(str(o.slug)) || slugify(title) || "app", kind, summary: rename(summary),
    requirements, edgeCases, nonGoals, questions, decisions: [],
  };

  const scan = (where: string, text: string) => {
    if (PLACEHOLDER.test(text)) problems.push(`${where} still has a placeholder (TBD, FIXME or TODO:): "${text}". Decide and write it out.`);
  };
  scan("summary", spec.summary);
  for (const r of requirements) for (const k of ["statement", "given", "when", "then", "assumption"] as const) scan(`${r.id} "${k}"`, r[k] ?? "");
  for (const e of edgeCases) scan("An edge case", `${e.input} ${e.expected}`);
  for (const g of nonGoals) scan("A non-goal", g);
  for (const q of questions) scan("A question", [q.question, q.why, ...q.options].join(" "));

  return problems.length ? fail(problems, notes) : { value: spec, problems, notes };
};
