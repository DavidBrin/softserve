import type { Gates, Plan, PlannedExport, PlannedFile, UiElement } from "../types";
import { allowedPath, cleanPath, fail, findCycle, isObj, isSafePath, isTestPath, list, readJson, resolvePath, str } from "./shared";
import { STDLIB } from "./stdlib";

const isCode = (p: string) => /\.(js|py)$/.test(p);
const kebab = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

function readExport(item: unknown): PlannedExport | null {
  const o = isObj(item) ? item : { name: item };
  const name = str(o.name);
  if (!/^[A-Za-z_$][\w$]*$/.test(name) || name === "default") return null;
  const signature = str(o.signature) || name;
  const k = str(o.kind).toLowerCase();
  const kind = k.includes("class") ? "class" : k.includes("func") ? "function" : /const|var|object/.test(k) ? "const" : signature.includes("(") ? "function" : "const";
  return { name, kind, signature, behaviour: str(o.behaviour) };
}

/** The planned path an import refers to, however the model spelled it. */
function importTarget(from: string, spec: string, paths: Set<string>, py: boolean): string | null {
  const s = spec.trim();
  const tries = [cleanPath(s), resolvePath(from, s)];
  if (py) tries.push(`${s.replace(/^\.+/, "").replace(/\./g, "/")}.py`);
  for (const t of tries) {
    if (!t) continue;
    for (const c of [t, `${t}.${py ? "py" : "js"}`]) if (paths.has(c)) return c;
  }
  return null;
}

export const checkPlan: Gates["checkPlan"] = (raw, spec, maxFiles = 8) => {
  const json = readJson(raw);
  if ("error" in json) return fail([json.error]);
  const o = json.value;
  if (!isObj(o)) return fail(["The reply must be one JSON object."]);
  const problems: string[] = [];
  const notes: string[] = [];
  const web = spec.kind === "web";
  const entry = web ? "src/main.js" : "main.py";
  const reqIds = new Set(spec.requirements.map((r) => r.id));

  const entries = new Map<string, { file: Record<string, unknown>; text: string }>();
  for (const item of list(o.files)) {
    if (!isObj(item)) continue;
    const path = cleanPath(str(item.path));
    if (isTestPath(path) || /\.md$/i.test(path) || /^(package\.json|open-me\.html)$/.test(path)) {
      notes.push(`Dropped ${path}: tests and packaging files are added separately.`);
      continue;
    }
    if (!isSafePath(path)) problems.push(`"${str(item.path)}" is not a safe relative path.`);
    else if (!allowedPath(path, spec.kind))
      problems.push(`${path} is not allowed. A ${spec.kind} project may use ${web ? "index.html, styles.css, src/**/*.js, *.svg and *.json" : "*.py, *.txt, *.json and *.csv"}.`);
    else {
      const text = JSON.stringify({ ...item, path });
      const before = entries.get(path);
      if (before && before.text !== text) problems.push(`${path} is planned twice with different contents; merge the two entries.`);
      entries.set(path, { file: item, text });
    }
  }
  const byLower = new Map<string, string>();
  for (const p of entries.keys()) {
    const other = byLower.get(p.toLowerCase());
    if (other) problems.push(`${other} and ${p} differ only in case; rename one.`);
    byLower.set(p.toLowerCase(), p);
  }
  if (web)
    for (const [path, purpose] of [["index.html", "The page."], ["styles.css", "The styles."]] as const)
      if (!entries.has(path)) {
        entries.set(path, { file: { purpose }, text: "" });
        notes.push(`Added ${path} to the plan.`);
      }
  if (!entries.has(entry)) problems.push(`Plan the entry file ${entry}.`);

  const paths = new Set(entries.keys());
  const files: PlannedFile[] = [...entries].map(([path, { file }]) => {
    const code = isCode(path);
    const exports: PlannedExport[] = [];
    for (const item of code ? list(file.exports) : []) {
      const e = readExport(item);
      if (!e) notes.push(`${path}: dropped an export without a usable name.`);
      else if (!exports.some((x) => x.name === e.name)) exports.push(e);
    }
    if (path === "main.py" && !exports.some((e) => e.name === "main"))
      exports.push({ name: "main", kind: "function", signature: "main(argv)", behaviour: "Runs the program and returns the exit code." });
    const requirements = [...new Set(list(file.requirements).map((r) => str(r).toUpperCase()).filter((r) => reqIds.has(r)))];
    return { path, purpose: str(file.purpose), pure: code && path !== "src/main.js" && file.pure === true, exports, imports: [], requirements };
  });
  const byPath = new Map(files.map((f) => [f.path, f]));

  for (const f of files) {
    if (!isCode(f.path)) continue;
    for (const item of list(entries.get(f.path)!.file.imports)) {
      if (!isObj(item)) continue;
      const from = str(item.from);
      const names = [...new Set(list(item.names).map(str).filter((x) => x && x !== "*"))];
      const target = importTarget(f.path, from, paths, !web);
      if (!target) {
        const external = !web && STDLIB.has(from.split(".")[0]!);
        if (external || !names.length) notes.push(`${f.path}: dropped the planned import of "${from}".`);
        else problems.push(`${f.path} imports from "${from}", which is not a planned file. Plan it or remove the import.`);
        continue;
      }
      if (target === f.path || !isCode(target) || !names.length) continue;
      for (const name of names)
        if (!byPath.get(target)!.exports.some((e) => e.name === name))
          problems.push(`${f.path} imports "${name}" from ${target}, which does not plan that export; add it to the exports of ${target} or remove it from the import.`);
      const existing = f.imports.find((i) => i.from === target);
      if (existing) existing.names = [...new Set([...existing.names, ...names])];
      else f.imports.push({ from: target, names });
    }
  }

  const sources = files.length;
  if (sources < 2 || sources > maxFiles) problems.push(`The plan has ${sources} files; use 2 to ${maxFiles}.`);
  const cycle = findCycle(new Map(files.map((f) => [f.path, f.imports.map((i) => i.from)])));
  if (cycle) problems.push(`There is an import cycle: ${cycle.join(" -> ")}. Break it.`);
  for (const id of reqIds)
    if (!files.some((f) => f.requirements.includes(id))) problems.push(`No file owns ${id}; add "${id}" to the "requirements" of the file that implements it.`);
  if (!files.some((f) => f.pure && f.exports.length))
    problems.push('At least one module needs "pure": true and exports: put the logic in a module that touches neither the DOM nor stdin/stdout.');

  let ui: UiElement[] = [];
  const renamedIds: [string, string][] = [];
  if (web) {
    for (const item of list(o.ui)) {
      if (!isObj(item)) continue;
      const given = str(item.id).replace(/^#/, "");
      const id = kebab(given);
      if (!id) continue;
      if (id !== given) renamedIds.push([given, id]);
      const element = { id, role: str(item.role), purpose: str(item.purpose) };
      const before = ui.find((u) => u.id === id);
      if (!before) ui.push(element);
      else if (before.role !== element.role) problems.push(`The UI id "${id}" is used for two different elements; give each its own id.`);
    }
    if (!ui.length) notes.push("The plan names no UI ids, so no UI check can target anything.");
  }
  // Keep mentions of a renamed id in step with its new spelling.
  const follow = (s: string) =>
    renamedIds.reduce((out, [a, b]) => (/[A-Z_]/.test(a) ? out.replace(new RegExp(`(?<![\\w-])${a.replace(/[^\w-]/g, "\\$&")}(?![\\w-])`, "g"), b) : out.replaceAll(`#${a}`, `#${b}`)), s);
  for (const f of files) {
    f.purpose = follow(f.purpose);
    for (const e of f.exports) e.behaviour = follow(e.behaviour);
  }

  const decisions = list(o.decisions).filter(isObj)
    .map((d) => ({ what: str(d.what), why: str(d.why), alternative: str(d.alternative) }))
    .filter((d) => d.what).slice(0, 4);
  if (!decisions.length) notes.push("The plan records no design decisions.");

  const plan: Plan = { approach: follow(str(o.approach)), decisions, visualDirection: web ? follow(str(o.visualDirection)) : "", files, ui };
  return problems.length ? fail(problems, notes) : { value: plan, problems, notes };
};

export const batches: Gates["batches"] = (plan) => {
  const byPath = new Map(plan.files.map((f) => [f.path, f]));
  const order: string[] = [];
  const seen = new Set<string>();
  const visit = (path: string) => {
    if (seen.has(path) || !byPath.has(path)) return;
    seen.add(path);
    for (const i of byPath.get(path)!.imports) visit(i.from);
    order.push(path);
  };
  const shell = ["index.html", "styles.css"].filter((p) => byPath.has(p));
  const entry = ["src/main.js", "main.py"].find((p) => byPath.has(p));
  for (const p of shell) seen.add(p);
  for (const f of plan.files) if (f.path !== entry) visit(f.path);
  if (entry) visit(entry);
  // The page and styles go just before the entry script, which needs their ids and classes.
  order.splice(entry ? order.indexOf(entry) : order.length, 0, ...shell);
  const out: string[][] = [];
  for (let i = 0; i < order.length; i += 4) out.push(order.slice(i, i + 4));
  return out;
};
