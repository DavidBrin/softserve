import { full, simple } from "acorn-walk";
import MagicString from "magic-string";
import type { CliCheck, CliRun, FileMap, Gates, Plan, Spec, TestSuite, UiCheck, UiStep } from "../types";
import { jsError, parseJs } from "./code";
import { splitBlocks, parseFiles } from "./format";
import { pyImports, pyModulePath, scanPython } from "./python";
import { cleanPath, isObj, lf, list, readJson, resolvePath, str } from "./shared";
import { STDLIB } from "./stdlib";

const TEST_API = ["test", "it", "describe", "beforeEach", "afterEach"];
const ASSERTS = ["ok", "equal", "notEqual", "deepEqual", "notDeepEqual", "strictEqual", "deepStrictEqual", "throws", "doesNotThrow", "rejects", "match"];
const INTERACTIONS = ["click", "type", "select", "press"];
const reqId = (v: unknown) => str(v).toUpperCase();

/* ---------- unit tests: web ---------- */

export function webTitles(src: string): string[] {
  const out: string[] = [];
  try {
    simple(parseJs(src).ast, {
      CallExpression(n: any) {
        if (n.callee.name === "test" || n.callee.name === "it") out.push(titleOf(n) ?? "");
      },
    });
  } catch {
    /* a file that does not parse has no checks */
  }
  return out;
}
const titleOf = (call: any): string | null => {
  const a = call.arguments[0];
  return a?.type === "Literal" && typeof a.value === "string" ? a.value : a?.type === "TemplateLiteral" ? a.quasis[0].value.raw : null;
};

/** Returns the usable part of one web test file, or null. */
function webTest(path: string, src: string, ids: Set<string>, plan: Plan, titles: Set<string>, problems: string[]): string | null {
  const say = (m: string) => void problems.push(`${path}: ${m}`);
  let ast: any;
  try {
    ast = parseJs(src).ast;
  } catch (e) {
    say(jsError(e));
    return null;
  }
  const code = new MagicString(src);
  const assertNames = new Set<string>();
  const assertMembers = new Map<string, string>(); // local name -> assert member
  const namespaces = new Map<string, Set<string>>();
  let fatal = false;
  const badFile = (m: string) => ((fatal = true), say(m));

  for (const node of ast.body) {
    if (node.type !== "ImportDeclaration") continue;
    let source = String(node.source.value);
    const specs: any[] = node.specifiers;
    const fix = (to: string) => {
      if (to !== source) code.overwrite(node.source.start, node.source.end, JSON.stringify(to));
      source = to;
    };
    if (/^(node:)?assert(\/strict)?$/.test(source)) {
      fix("node:assert/strict");
      for (const s of specs) {
        const imported = s.imported?.name;
        if (!imported || imported === "strict" || imported === "default") assertNames.add(s.local.name);
        else if (ASSERTS.includes(imported)) assertMembers.set(s.local.name, imported);
        else badFile(`"${imported}" from node:assert/strict is not allowed; use ${ASSERTS.join(", ")}.`);
      }
    } else if (/^(node:)?test$/.test(source)) {
      fix("node:test");
      for (const s of specs)
        if (s.type === "ImportSpecifier" && !TEST_API.includes(s.imported.name))
          badFile(`"${s.imported.name}" from node:test is not allowed; use ${TEST_API.join(", ")}.`);
    } else {
      const raw = source.startsWith(".") ? resolvePath(path, source) : cleanPath(source);
      const bare = source.replace(/^(\.\.?\/)+/, "");
      const file = plan.files.find((f) => f.path.endsWith(".js") && [raw, `${raw}.js`, bare, `${bare}.js`].includes(f.path));
      if (!file) badFile(`cannot import "${source}"; only node:test, node:assert/strict and planned pure modules under ../src/.`);
      else if (!file.pure) badFile(`${file.path} is not a pure module, so it cannot be unit tested; use a ui check instead.`);
      else {
        fix(`../${file.path}`);
        const exported = new Set(file.exports.map((e) => e.name));
        for (const s of specs) {
          if (s.type === "ImportNamespaceSpecifier") namespaces.set(s.local.name, exported);
          else if (!exported.has(s.imported?.name))
            badFile(`${file.path} plans no export "${s.imported?.name ?? "default"}"; its exports are ${[...exported].join(", ")}.`);
        }
      }
    }
  }

  const inside: { start: number; end: number; message: string }[] = [];
  const bad = (n: any, message: string) => inside.push({ start: n.start, end: n.end, message });
  full(ast, (n: any) => {
    if (n.type === "ImportExpression" || (n.type === "CallExpression" && n.callee.name === "require")) bad(n, "use static imports only");
    if (n.type !== "MemberExpression" || n.object.type !== "Identifier") return;
    const member = n.computed ? n.property.value : n.property.name;
    if (assertNames.has(n.object.name) && !ASSERTS.includes(member)) bad(n, `assert.${member} is not allowed; use ${ASSERTS.join(", ")}`);
    const ns = namespaces.get(n.object.name);
    if (ns && !ns.has(member)) bad(n, `"${member}" is not a planned export`);
  });

  let kept = 0;
  const reported = new Set<number>();
  /** Walks the top level and describe bodies, removing tests that cannot be used. */
  const walk = (statements: any[], group: string | null) => {
    for (const statement of statements) {
      let call = statement.expression?.type === "AwaitExpression" ? statement.expression.argument : statement.expression;
      if (call?.type !== "CallExpression") continue;
      let callee = call.callee;
      if (callee.type === "MemberExpression" && ["only", "skip", "todo"].includes(callee.property.name)) {
        code.remove(callee.object.end, callee.end);
        callee = callee.object;
      }
      if (callee.name === "describe") {
        const body = call.arguments.find((a: any) => /Function/.test(a.type))?.body;
        if (body?.body) walk(body.body, /^R\d+\b/i.exec(titleOf(call) ?? "")?.[0] ?? group);
        continue;
      }
      if (callee.name !== "test" && callee.name !== "it") continue;
      const given = titleOf(call);
      const m = /^\s*\[?(r\d+)(?![a-z0-9])\]?[\s:._)-]*/i.exec(given ?? "");
      const id = (m?.[1] ?? (given === null ? null : group))?.toUpperCase();
      const label = given === null ? "a test without a text title" : `test "${given}"`;
      const errors = inside.filter((e) => e.start >= statement.start && e.end <= statement.end);
      for (const e of errors) reported.add(e.start), say(`${label}: ${e.message}.`);
      if (!id || !ids.has(id)) say(`${label}: the title must start with the id of a requirement (${[...ids].join(", ")}), like "R1 adds an item".`);
      if (errors.length || !id || !ids.has(id)) {
        code.remove(statement.start, statement.end);
        continue;
      }
      let title = `${id} ${given!.slice(m?.[0].length ?? 0)}`.trim();
      for (let i = 2; titles.has(title); i++) title = `${title.replace(/ \(\d+\)$/, "")} (${i})`;
      titles.add(title);
      const arg = call.arguments[0];
      if (arg.type === "Literal") {
        if (title !== given) code.overwrite(arg.start, arg.end, JSON.stringify(title));
      } else {
        const q = arg.quasis[0];
        const head = `${id} ${q.value.raw.slice(m?.[0].length ?? 0)}`;
        if (head !== q.value.raw) code.overwrite(q.start, q.end, head);
      }
      kept++;
    }
  };
  walk(ast.body, null);
  for (const e of inside) if (!reported.has(e.start)) badFile(`${e.message}.`);
  if (!kept && !fatal && !problems.some((p) => p.startsWith(`${path}:`))) say("it has no test() calls.");
  return fatal || !kept ? null : code.toString();
}

/* ---------- unit tests: python ---------- */

export const pyTitles = (src: string) => [...scanPython(src).code.matchAll(/^[ \t]+(?:async[ \t]+)?def[ \t]+(test\w*)/gm)].map((m) => m[1]!);

function pyTest(path: string, src: string, ids: Set<string>, plan: Plan, problems: string[]): string | null {
  const say = (m: string) => void problems.push(`${path}: ${m}`);
  const scan = scanPython(src);
  if (scan.error) {
    say(scan.error);
    return null;
  }
  const paths = new Set(plan.files.map((f) => f.path));
  let fatal = false;
  const badFile = (m: string) => ((fatal = true), say(m));
  const unplanned: { use: RegExp; message: string }[] = []; // "module.name" uses, judged method by method
  for (const i of pyImports(scan.code)) {
    const target = pyModulePath("", i.module, paths);
    if (!target) {
      if (!STDLIB.has(i.module.split(".")[0]!)) badFile(`cannot import "${i.module}"; only the standard library and planned pure modules.`);
      continue;
    }
    const file = plan.files.find((f) => f.path === target)!;
    const exported = new Set(file.exports.map((e) => e.name));
    if (!file.pure) badFile(`${target} is not a pure module, so it cannot be unit tested; use a cli check instead.`);
    if (!file.pure) continue;
    const planned = `${target} plans no export`;
    for (const n of i.names ?? [])
      if (!exported.has(n)) badFile(`${planned} "${n}"; its exports are ${[...exported].join(", ")}.`);
    if (i.names) continue;
    const module = i.module.replace(/\./g, "\\.");
    for (const m of scan.code.matchAll(new RegExp(`^(?![ \\t]*(?:import|from)\\b).*?(?<![\\w.])${module}\\.(\\w+)`, "gm")))
      if (!exported.has(m[1]!))
        unplanned.push({ use: new RegExp(`(?<![\\w.])${module}\\.${m[1]}(?!\\w)`), message: `${planned} "${m[1]}"; its exports are ${[...exported].join(", ")}` });
  }
  if (!/^class[ \t]+\w+[ \t]*\([^)]*TestCase[^)]*\)/m.test(scan.code)) badFile("put the tests in a class that extends unittest.TestCase.");

  const lines = src.split("\n");
  const codeLines = scan.code.split("\n");
  const drop = new Set<number>();
  const inMethods = new Set<number>();
  let kept = 0;
  codeLines.forEach((line, at) => {
    const m = /^([ \t]+)(?:async[ \t]+)?def[ \t]+(test\w*)/.exec(line);
    if (!m) return;
    const name = m[2]!;
    let start = at;
    while (/^[ \t]+@/.test(codeLines[start - 1] ?? "")) start--;
    let end = at + 1;
    // the body runs until a line of code that is not indented further than the def
    while (end < codeLines.length && (!codeLines[end]!.trim() || codeLines[end]!.match(/^[ \t]*/)![0].length > m[1]!.length || /^\s*\)/.test(codeLines[end]!))) end++;
    for (let i = start; i < end; i++) inMethods.add(i);
    const id = /^test_([rR]\d+)(?=_|$)/.exec(name)?.[1]?.toUpperCase();
    const wrong = unplanned.filter((u) => codeLines.slice(start, end).some((l) => u.use.test(l))).map((u) => u.message);
    if (!id || !ids.has(id)) wrong.unshift(`name test methods test_R<n>_<words> with a known requirement (${[...ids].join(", ")})`);
    if (!wrong.length) {
      lines[at] = lines[at]!.replace(name, name.replace(/^test_r/, "test_R"));
      kept++;
      return;
    }
    say(`${name}: ${[...new Set(wrong)].join("; ")}.`);
    for (let i = start; i < end; i++) drop.add(i);
  });
  // the same names used in setUp or module code cannot be cut out
  codeLines.forEach((l, i) => {
    if (!inMethods.has(i)) for (const u of unplanned) if (u.use.test(l)) badFile(`${u.message}.`);
  });
  if (!kept && !fatal && !problems.some((p) => p.startsWith(`${path}:`))) say("it has no test methods.");
  if (fatal || !kept) return null;
  let out = lines.filter((_, i) => !drop.has(i));
  // a class left without any method needs a body
  out = out.flatMap((l, i) => (/^class\b.*:\s*$/.test(l) && !/^[ \t]+\S/.test(out.slice(i + 1).find((x) => x.trim()) ?? "") ? [l, "    pass"] : [l]));
  return out.join("\n");
}

/* ---------- ui and cli checks ---------- */

function uiStep(value: unknown, ids: Set<string>): UiStep | string {
  if (!isObj(value)) return "a step is not an object";
  const what = str(value.do);
  if (what === "reload") return { do: "reload" };
  if (what === "wait") return { do: "wait", ms: Math.min(Math.max(Number(value.ms) || 0, 0), 2000) };
  const target = str(value.target).replace(/^#/, "");
  if (!["click", "type", "select", "press", "expectText", "expectNoText", "expectValue", "expectVisible", "expectHidden", "expectCount"].includes(what))
    return `unknown step "${what}"`;
  if (!ids.has(target)) return `"${target}" is not a planned UI id (${[...ids].join(", ")})`;
  const css = str(value.css) || undefined;
  if (what === "expectCount") {
    const count = Number(value.count ?? NaN);
    return css && Number.isInteger(count) && count >= 0 ? { do: what, target, css, count } : 'expectCount needs "css" and a whole-number "count"';
  }
  const step: Record<string, unknown> = { do: what, target };
  if (css) step.css = css;
  if (value.nth !== undefined && value.nth !== null && Number.isInteger(Number(value.nth))) step.nth = Number(value.nth);
  const field = ({ type: "text", select: "value", press: "key", expectText: "contains", expectNoText: "contains", expectValue: "equals" } as Record<string, string>)[what];
  if (field) {
    const v = value[field];
    if (typeof v !== "string" && typeof v !== "number") return `"${what}" needs "${field}"`;
    if (v === "" && (field === "key" || field === "contains")) return `"${what}" needs a non-empty "${field}"`;
    step[field] = String(v);
  }
  return step as unknown as UiStep;
}

function uiCheck(o: Record<string, unknown>, ids: Set<string>): Omit<UiCheck, "name" | "requirement"> | string {
  const steps: UiStep[] = [];
  for (const raw of list(o.steps)) {
    const s = uiStep(raw, ids);
    if (typeof s === "string") return s;
    steps.push(s);
  }
  if (!steps.some((s) => s.do.startsWith("expect"))) return "it has no expect step";
  const first = steps.findIndex((s) => INTERACTIONS.includes(s.do));
  if (first >= 0 && !steps.slice(first).some((s) => s.do.startsWith("expect"))) return "add an expect step after the interaction";
  return { steps };
}

function cliCheck(o: Record<string, unknown>): Omit<CliCheck, "name" | "requirement"> | string {
  const strings = (v: unknown) => (typeof v === "string" ? [v] : list(v).map(String)).filter(Boolean);
  const files: FileMap = {};
  for (const [name, body] of Object.entries(isObj(o.files) ? o.files : {})) files[cleanPath(name)] = typeof body === "string" ? body : JSON.stringify(body);
  let expects = false;
  const runs: CliRun[] = list(o.runs).filter(isObj).map((r) => {
    const run: CliRun = {
      args: typeof r.args === "string" ? r.args.split(/\s+/).filter(Boolean) : list(r.args).map(String),
      stdin: typeof r.stdin === "string" ? r.stdin : "",
      stdoutContains: strings(r.stdoutContains),
      ...(strings(r.stdoutLacks).length && { stdoutLacks: strings(r.stdoutLacks) }),
      stderrContains: strings(r.stderrContains),
      exitCode: Number.isInteger(r.exitCode) ? (r.exitCode as number) : null,
    };
    if (run.stdoutContains.length || run.stderrContains.length || run.exitCode !== null) expects = true;
    else run.exitCode = 0; // a setup step is expected to succeed
    return run;
  });
  if (!runs.length) return "it has no runs";
  return expects ? { files, runs } : "no run expects anything; give stdoutContains, stderrContains or exitCode";
}

function parseChecks(raw: string): { value: unknown } | { error: string } | null {
  const text = lf(raw);
  const marked = /={2,}[ \t]*CHECKS[ \t]*={2,}[ \t]*\n([\s\S]*?)(?=\n[ \t]*={2,}[ \t]*(?:END|FILE)\b|$)/i.exec(text);
  if (marked) return readJson(marked[1]!);
  // Markers forgotten: take the JSON in front of the first file block.
  const head = text.split(/^[ \t]*={2,}[ \t]*FILE\b/im)[0]!;
  return /^\s*(```\w*\s*)?\{/.test(head) ? readJson(head) : null;
}

const EMPTY: TestSuite = { files: {}, ui: [], cli: [] };

/** The checks that still hold after a change: those of untouched requirements that fit the new plan. */
export const keepTests: Gates["keepTests"] = (tests, spec, plan, changed) => {
  const requirements = spec.requirements.filter((r) => !changed.includes(r.id));
  if (!requirements.length) return EMPTY;
  // Sent through the gate again, which cuts out single tests that name another requirement or a planned name that is gone.
  const raw = [`=== CHECKS ===\n${JSON.stringify({ ui: tests.ui, cli: tests.cli })}\n=== END CHECKS ===`,
    ...Object.entries(tests.files).map(([path, text]) => `=== FILE: ${path} ===\n${text.trimEnd()}\n=== END FILE ===`)].join("\n");
  return checkTests(raw, { ...spec, requirements }, plan).value ?? EMPTY;
};

export const checkTests: Gates["checkTests"] = (raw, spec, plan, only) => {
  if (only) {
    // Checks for requirements that already have theirs are left out rather than sent back.
    const others = spec.requirements.map((r) => r.id).filter((id) => !only.includes(id));
    const all = checkTests(raw, spec, plan);
    const value = all.value && keepTests(all.value, spec, plan, others);
    const empty = !value || (!value.ui.length && !value.cli.length && !Object.keys(value.files).length);
    return { ...all, value: empty ? null : value, problems: all.problems.filter((p) => !others.some((id) => p.startsWith(`${id} has no check`))) };
  }
  const problems: string[] = [];
  const notes: string[] = [];
  const web = spec.kind === "web";
  const ids = new Set(spec.requirements.map((r) => r.id));
  const suite: TestSuite = { files: {}, ui: [], cli: [] };
  const layer = web ? "ui" : "cli";

  const parsed = parseChecks(raw);
  if (parsed && "error" in parsed) problems.push(`The CHECKS block: ${parsed.error}`);
  const checks = parsed && "value" in parsed && isObj(parsed.value) ? parsed.value : {};
  if (list(checks[web ? "cli" : "ui"]).length) notes.push(`Ignored ${web ? "cli" : "ui"} checks in a ${spec.kind} project.`);
  const uiIds = new Set(plan.ui.map((u) => u.id));
  const names = new Set<string>();
  list(checks[layer]).forEach((item, i) => {
    if (!isObj(item)) return;
    const requirement = reqId(item.requirement);
    let name = str(item.name) || `${requirement} check ${i + 1}`;
    for (let n = 2; names.has(name); n++) name = `${str(item.name) || requirement} (${n})`;
    const body = ids.has(requirement) ? (web ? uiCheck(item, uiIds) : cliCheck(item)) : `"requirement" must be one of ${[...ids].join(", ")}`;
    if (typeof body === "string") return void problems.push(`${layer} check "${name}": ${body}.`);
    names.add(name);
    (suite[layer] as object[]).push({ name, requirement, ...body });
  });

  const hasBlocks = splitBlocks(raw).some((b) => b.type === "FILE");
  const files = hasBlocks ? parseFiles(raw, []) : { files: {}, truncated: [], problems: [] };
  problems.push(...files.problems);
  const titles = new Set<string>();
  for (const [name, src] of Object.entries(files.files)) {
    const base = name.split("/").pop()!;
    const path = `tests/${base}`;
    if (web ? !/^[\w.-]+\.test\.js$/.test(base) : !/^test_\w+\.py$/.test(base)) {
      problems.push(`${name}: unit test files are named ${web ? "tests/<name>.test.js" : "tests/test_<name>.py"}.`);
      continue;
    }
    const usable = web ? webTest(path, src, ids, plan, titles, problems) : pyTest(path, src, ids, plan, problems);
    if (usable !== null) suite.files[path] = usable;
  }

  for (const id of uncovered(spec, suite, []))
    problems.push(`${id} has no check; add a ${layer} or unit check with requirement "${id}"`);
  const empty = !suite.ui.length && !suite.cli.length && !Object.keys(suite.files).length;
  return { value: empty ? null : suite, problems, notes };
};

/** Excluded ids look like "ui:<name>", "cli:<name>", "unit:<title or method>" or "unit:<path>". */
export const uncovered: Gates["uncovered"] = (spec, tests, excluded) => {
  const out = new Set(excluded.map((e) => e.id));
  const covered = new Set<string>();
  for (const c of tests.ui) if (!out.has(`ui:${c.name}`)) covered.add(c.requirement);
  for (const c of tests.cli) if (!out.has(`cli:${c.name}`)) covered.add(c.requirement);
  const unit = [...out].filter((id) => id.startsWith("unit:")).map((id) => id.slice(5));
  for (const [path, src] of Object.entries(tests.files)) {
    if (unit.includes(path)) continue;
    const py = path.endsWith(".py");
    for (const title of py ? pyTitles(src) : webTitles(src)) {
      const excludedHere = unit.some((u) => u === title || [" > ", "::", ".", ":", "/"].some((sep) => u.endsWith(sep + title)));
      const id = (py ? /^test_(R\d+)/ : /^(R\d+)\b/).exec(title)?.[1];
      if (id && !excludedHere) covered.add(id);
    }
  }
  return spec.requirements.map((r) => r.id).filter((id) => !covered.has(id));
};
