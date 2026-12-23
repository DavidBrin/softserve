#!/usr/bin/env node
/**
 * Runs one role against the real Gemini API, through the real prompts and ladder.
 *
 *   GEMINI_API_KEY=... node scripts/try-role.mjs <role> <dir> [--lite | --model x] [--strong] [--write a,b] [--prompt|--gate]
 *
 * <dir> holds the run: start with request.txt. Each role reads what earlier ones left (spec.json, plan.json,
 * tests.txt, files/) and writes its own answer there. repair also reads failures.json (CheckResult[]), judge
 * reads test.txt and claim.txt. problems.json (string[]) is passed on if present.
 *   --lite    only the Flash-Lite models, to save the small daily quota of the strong ones
 *   --model x only that model
 *   --prompt  print the prompt and stop; no call
 *   --gate    put the answer already in <dir> through its gate again; no call
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

// Lets plain node import this project's TypeScript: resolves "@/" and extensionless paths, strips types.
const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    const base = specifier.startsWith("@/") ? new URL(specifier.slice(2), src)
      : /^\.\.?\//.test(specifier) && context.parentURL ? new URL(specifier, context.parentURL) : null;
    if (base) for (const end of [".ts", "/index.ts"]) {
      const path = fileURLToPath(base) + end;
      if (existsSync(path)) return { url: pathToFileURL(path).href, format: "module", shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (!url.endsWith(".ts")) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { runLadder, realClock } = await import("../src/server/ladder.ts");
const { roleConfig } = await import("../src/server/models.ts");
const { parseStep } = await import("../src/server/payloads.ts");
const { promptFor } = await import("../src/server/prompts/index.ts");
const { gates } = await import("../src/lib/gates/index.ts");

const [role, dir, ...flags] = process.argv.slice(2);
if (!role || !dir) { console.error("usage: try-role.mjs <role> <dir> [--lite | --model x] [--strong] [--write a,b] [--prompt|--gate]"); process.exit(2); }
const at = (name) => path.join(dir, name);
const text = (name, fallback) => (existsSync(at(name)) ? readFileSync(at(name), "utf8") : fallback);
const json = (name, fallback) => (existsSync(at(name)) ? JSON.parse(readFileSync(at(name), "utf8")) : fallback);

function readTree(root, prefix = "") {
  if (!existsSync(root)) return {};
  return Object.assign({}, ...readdirSync(root).map((name) => {
    const full = path.join(root, name);
    return statSync(full).isDirectory() ? readTree(full, `${prefix}${name}/`) : { [prefix + name]: readFileSync(full, "utf8") };
  }));
}

// Earlier answers go through their gates, as in the app, so each role sees what it would really get.
const request = text("request.txt", "").trim();
const must = (name, gate) => { if (!gate.value) throw new Error(`${name}: ${gate.problems.join(" ")}`); return gate.value; };
const spec = role === "spec" ? null : must("spec.json", gates.checkSpec(text("spec.json", ""), request));
if (spec) spec.decisions = spec.questions.map((q) => ({ question: q.question, answer: q.options[q.defaultIndex], byUser: false }));
const plan = role === "spec" || role === "plan" ? null : must("plan.json", gates.checkPlan(text("plan.json", ""), spec));
const problems = json("problems.json", []);
const files = readTree(at("files"));
const suite = role === "repair" ? must("tests.txt", gates.checkTests(text("tests.txt", ""), spec, plan)) : null;
const writeFlag = flags.includes("--write") ? flags[flags.indexOf("--write") + 1].split(",") : null;
const payload = {
  spec: () => ({ request, problems }),
  plan: () => ({ spec, problems }),
  tests: () => ({ spec, plan, problems }),
  build: () => ({ spec, plan, existing: files, problems, write: writeFlag ?? gates.batches(plan).find((b) => b.some((p) => !(p in files))) ?? [] }),
  repair: () => ({ spec, plan, files, tests: suite, failures: json("failures.json", []), findings: json("findings.json", []), previousAttempt: "", problems }),
  judge: () => ({ spec, plan, test: text("test.txt", ""), claim: text("claim.txt", ""), problems }),
  review: () => ({ spec, plan, files, results: json("results.json", []), problems }),
}[role]();

/** What the app's gate says about an answer. */
function gate(raw) {
  if (role === "spec") return gates.checkSpec(raw, request);
  if (role === "plan") return gates.checkPlan(raw, spec);
  if (role === "tests") return gates.checkTests(raw, spec, plan);
  if (role === "review") return gates.checkFindings(raw, files, spec);
  if (role === "judge") return { problems: gates.parseVerdict(raw) ? [] : ["unreadable verdict"], notes: [] };
  if (role === "repair") {
    const repair = gates.parseRepair(raw);
    const applied = gates.applyRepair(files, repair, plan);
    const changed = Object.keys(applied.files).filter((p) => applied.files[p] !== files[p]);
    for (const p of changed) if (!flags.includes("--gate")) writeFileSync(at(`files/${p}`), applied.files[p]);
    return { problems: [...repair.problems, ...applied.problems], notes: [`changed ${changed.join(", ") || "nothing"}; disputes ${JSON.stringify(repair.disputes)}`] };
  }
  const answer = gates.parseFiles(raw, payload.write);
  for (const [name, body] of Object.entries(answer.files)) {
    mkdirSync(path.dirname(at(`files/${name}`)), { recursive: true });
    writeFileSync(at(`files/${name}`), body);
  }
  const code = gates.checkCode({ ...files, ...answer.files }, Object.keys(answer.files), plan, spec.kind);
  return { problems: [...answer.problems, ...Object.entries(code.problems).flatMap(([p, list]) => list.map((m) => `${p}: ${m}`))], notes: code.notes };
}
function report(raw) {
  const { problems: found, notes } = gate(raw);
  console.error(`${role} gate: ${found.length ? "FAIL" : "pass"}`);
  for (const p of found) console.error(`  problem: ${p}`);
  for (const n of notes) console.error(`  note: ${n}`);
}
const answerFile = at(`${role}.${roleConfig(role, false).schema ? "json" : "txt"}`);
if (flags.includes("--gate")) { report(readFileSync(answerFile, "utf8")); process.exit(0); }

const parsed = parseStep({ role, payload });
if (!parsed.ok) { console.error(parsed.message); process.exit(2); }
const prompt = promptFor(role, parsed.step.payload);
if (flags.includes("--prompt")) { console.log(`${prompt.system}\n\n----------\n\n${prompt.user}`); process.exit(0); }
if (!process.env.GEMINI_API_KEY) { console.error("GEMINI_API_KEY is not set"); process.exit(2); }

const config = { ...roleConfig(role, flags.includes("--strong")) };
const only = flags.includes("--model") ? flags[flags.indexOf("--model") + 1] : null;
if (only) config.ladder = [only];
const started = Date.now();
let answer = "", first = 0;
for await (const event of runLadder({
  prompt, config, apiKey: process.env.GEMINI_API_KEY, fetch, clock: realClock, signal: new AbortController().signal,
  skip: flags.includes("--lite") ? config.ladder.filter((m) => !m.includes("lite")) : [],
})) {
  if (event.type === "text") { first ||= Date.now() - started; answer += event.delta; }
  else console.error(`${role} +${((Date.now() - started) / 1000).toFixed(1)}s`, JSON.stringify(event));
}
console.error(`${role}: first text ${(first / 1000).toFixed(1)}s, total ${((Date.now() - started) / 1000).toFixed(1)}s, ${answer.length} characters`);
if (!answer) process.exit(1);
writeFileSync(answerFile, answer);
report(answer);
