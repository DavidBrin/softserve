import { containsWords } from "./words";
import type { CheckResult, CliCheck, CliRun, FileMap, Kind, Plan, Runner, UiCheck } from "@/lib/types";
import { inspectWeb as realInspectWeb } from "@/lib/gates";
import { buildPage, singleFile, type Page } from "./document";
import { bootScript, nonce, openFrame, policy, SANDBOX, type Frame, type Message } from "./frame";
import { dataUrl, graphProblems, nestedUrl, problemText } from "./modules";
import { PAGE } from "./page-harness";
import { PYTHON_WORKER } from "./python-source";
import { BUILTIN_URLS, BUILTINS, WORKER_HOST, workerUrl } from "./test-worker";

/** SANDBOX is the sandbox attribute any frame showing preview() must carry. */
export { singleFile, SANDBOX };

export interface RunnerOptions {
  inspectWeb?: (files: FileMap, plan: Plan) => CheckResult[];
  /** Milliseconds. Defaults follow SPEC section 6. */
  limits?: Partial<Limits>;
}
interface Limits { unit: number; python: number; ui: number; load: number }
const LIMITS: Limits = { unit: 10_000, python: 40_000, ui: 15_000, load: 90_000 };

type Cause = NonNullable<CheckResult["cause"]>;
type Layer = CheckResult["layer"];
const make = (layer: Layer, name: string, requirement: string | null, status: CheckResult["status"], cause: Cause | null = null, detail = "", file: string | null = null): CheckResult =>
  ({ id: `${layer}:${name}`, layer, name, requirement, status, cause: status === "fail" ? cause ?? "throw" : null, detail: detail.trim().slice(0, 6000), file });

/** Unit results say which test file they came from. */
const from = (testFile: string, results: CheckResult[]) => results.map((r) => ({ ...r, testFile }));

/** Ids must be unique; a repeated title gets a number. */
function unique(results: CheckResult[]): CheckResult[] {
  const seen = new Set<string>();
  for (const r of results) {
    const id = r.id;
    for (let n = 2; seen.has(r.id); n++) r.id = `${id} (${n})`;
    seen.add(r.id);
  }
  return results;
}
const errorText = (e: unknown) => e instanceof Error ? `${e.name}: ${e.message}` : String(e);

export function createRunner(options: RunnerOptions = {}): Runner {
  const limits = { ...LIMITS, ...options.limits };
  const inspectWeb = options.inspectWeb ?? realInspectWeb;
  /** Everything in flight, so dispose() can settle it. */
  const open = new Set<() => void>();

  /* ---------- web: page checks ---------- */

  type UiOutcome = { ok: boolean; cause: Cause | null; detail: string; file: string | null };
  function runPage(page: Page, mode: "boot" | "check", steps: UiCheck["steps"]): Promise<UiOutcome> {
    return new Promise((resolve) => {
      let frame: Frame | null = null, left: unknown = null, at = "", errors: { text: string }[] = [];
      const finish = (r: UiOutcome) => { clearTimeout(timer); open.delete(stop); frame?.close(); frame = null; resolve(r); };
      const stop = () => finish({ ok: false, cause: "timeout", detail: "The run was stopped", file: null });
      const timer = setTimeout(() => finish({
        ok: false, cause: "timeout", file: null,
        detail: `The page stopped responding: nothing came back within ${limits.ui / 1000} seconds${at ? `, during "${at}"` : " while it was starting"}. Look for an endless loop, or a link or form that leaves the page.${errors.map((e) => `\nUncaught error: ${e.text}`).join("")}`,
      }), limits.ui);
      open.add(stop);
      const start = (state: unknown) => {
        const id = nonce();
        let started = false;
        frame = openFrame(pageHtml(page, { mode, steps, state, nonce: id, key: "" }), id, (m: Message) => {
          if (m.t === "state") left = m.state;
          else if (m.t === "hello") { if (started) { frame?.close(); start(left); } started = true; } // the app reloaded itself
          else if (m.t === "step") at = m.words;
          else if (m.t === "error") errors = m.errors;
          else if (m.t === "reload") { frame?.close(); start(m.state); }
          else if (m.t === "done") finish({ ok: m.ok, cause: m.cause ?? null, detail: m.detail ?? "", file: m.file ?? null });
        });
      };
      start(null);
    });
  }

  async function ui(files: FileMap, checks: UiCheck[]): Promise<CheckResult[]> {
    const results: CheckResult[] = [];
    try {
      const page = buildPage(files, { guard: true });
      const broken = page.problems.map(problemText).join("\n");
      if (page.broken) {
        results.push(make("boot", "start", null, "fail", "load", `The app cannot start.\n${broken}`, page.problems[0]!.file));
        return unique([...results, ...checks.map((c) => make("ui", c.name, c.requirement, "skipped", null, "Not run: the app did not load"))]);
      }
      const boot = await runPage(page, "boot", []);
      results.push(boot.ok && !broken
        ? make("boot", "start", null, "pass", null, boot.detail)
        : make("boot", "start", null, "fail", broken ? "load" : boot.cause, [broken, boot.ok ? "" : boot.detail].filter(Boolean).join("\n"), broken ? page.problems[0]!.file : boot.file));
      for (const c of checks) {
        const r = await runPage(page, "check", c.steps);
        results.push(make("ui", c.name, c.requirement, r.ok ? "pass" : "fail", r.cause, r.detail, r.file));
      }
    } catch (e) {
      const left = checks.slice(Math.max(0, results.length - 1));
      if (!results.length) results.push(make("boot", "start", null, "fail", "load", `The page could not be built: ${errorText(e)}`));
      results.push(...left.map((c) => make("ui", c.name, c.requirement, "skipped", null, `Not run: ${errorText(e)}`)));
    }
    return unique(results);
  }

  /* ---------- unit tests: shared bookkeeping ---------- */

  /** Collects one test file's messages. Tests that never ran are reported as skipped, the one that hung as failed. */
  function collector(path: string, requirement: (t: { title: string; groups?: string[] }) => string | null) {
    let plan: { key?: string; title: string; groups?: string[] }[] | null = null, loaded: CheckResult | null = null, current = -1;
    const results: (CheckResult | undefined)[] = [];
    const index = (m: Message) => m.i ?? plan?.findIndex((p) => p.key === m.key) ?? -1;
    const put = (i: number, status: CheckResult["status"], cause: Cause | null, detail: string, file: string | null) => {
      const t = plan?.[i]; if (t) results[i] = make("unit", t.title, requirement(t), status, cause, detail, file);
    };
    return {
      take(m: Message) {
        if (m.t === "plan") plan = m.tests;
        else if (m.t === "load") loaded = make("unit", path, null, "fail", "load", `The test file could not be loaded.\n${m.detail}`, m.file ?? null);
        else if (m.t === "start") current = index(m);
        else if (m.t === "result") put(index(m), m.skip ? "skipped" : m.bad ? "fail" : "pass", m.bad?.cause, m.bad?.detail ?? (m.skip ? `Skipped by the test itself. ${m.detail ?? ""}` : ""), m.bad?.file ?? null);
        else if (m.t === "group") plan?.forEach((p, i) => { if (!results[i] && (p.key ?? "").startsWith(m.key)) put(i, "fail", m.bad.cause, m.bad.detail, m.bad.file); });
      },
      finish(stopped: { cause: Cause; detail: string } | null): CheckResult[] {
        if (loaded) return [loaded];
        if (!plan) return [make("unit", path, null, "fail", "load", stopped ? `The test file never finished loading. ${stopped.detail}` : "The test file could not be loaded")];
        if (!plan.length) return [make("unit", path, null, "fail", "load", "The file contains no tests")];
        const stuck = plan[current]?.title;
        plan.forEach((_, i) => {
          if (results[i]) return;
          if (i === current && stopped) put(i, "fail", stopped.cause, stopped.detail, null);
          else put(i, "skipped", null, stopped ? `Not run: "${stuck}" stopped the tests` : "Not run", null);
        });
        return results.filter((r) => r !== undefined);
      },
    };
  }

  async function webUnit(files: FileMap, tests: FileMap): Promise<CheckResult[]> {
    const all = { ...files, ...tests }, paths = Object.keys(tests).filter((p) => p.endsWith(".js")).sort();
    const sets = new Map<string, CheckResult[]>(), jobs: { path: string; url: string }[] = [];
    for (const path of paths) {
      const load = (detail: string, file: string | null) => sets.set(path, [make("unit", path, null, "fail", "load", `The test file could not be loaded.\n${detail}`, file)]);
      try {
        const problems = graphProblems(all, [path], BUILTINS);
        if (problems.length) { load(problems.map(problemText).join("\n"), problems.find((p) => p.file in files)?.file ?? null); continue; }
        const made = nestedUrl(all, path, BUILTIN_URLS);
        if ("cycle" in made) load(`These files import each other in a circle, so they cannot be loaded for testing: ${made.cycle.join(" -> ")}`, made.cycle[0]!);
        else jobs.push({ path, url: workerUrl(made.url) });
      } catch (e) { load(errorText(e), null); }
    }
    if (jobs.length) await new Promise<void>((resolve) => {
      const id = nonce(), waiting = new Map<string, { done: (s: { cause: Cause; detail: string } | null) => void; take: (m: Message) => void }>();
      const frame = openFrame(`<!doctype html><html><head>${policy()}${bootScript(WORKER_HOST, { nonce: id })}</head><body></body></html>`, id, (m) => {
        if (m.t === "hello") for (const j of jobs) frame.send({ t: "spawn", id: j.path, url: j.url });
        const w = waiting.get(m.id); if (!w) return;
        if (m.t === "crash") w.done({ cause: "throw", detail: m.detail });
        else { w.take(m); if (m.t === "end" || m.t === "load") w.done(null); }
      });
      const stop = () => { for (const w of [...waiting.values()]) w.done({ cause: "timeout", detail: "The run was stopped" }); };
      open.add(stop);
      for (const j of jobs) {
        const c = collector(j.path, (t) => [t.title, ...(t.groups ?? []).reverse()].map((s) => /^R\d+\b/.exec(s)?.[0]).find(Boolean) ?? null);
        const timer = setTimeout(() => waiting.get(j.path)?.done({ cause: "timeout", detail: `It did not finish within ${limits.unit / 1000} seconds` }), limits.unit);
        waiting.set(j.path, {
          take: c.take,
          done: (stopped) => {
            clearTimeout(timer);
            waiting.delete(j.path);
            frame.send({ t: "stop", id: j.path });
            sets.set(j.path, c.finish(stopped));
            if (!waiting.size) { open.delete(stop); setTimeout(() => frame.close(), 50); resolve(); } // time for the stop to arrive
          },
        });
      }
    });
    return unique(paths.flatMap((p) => from(p, sets.get(p) ?? [])));
  }

  /* ---------- python: one warm interpreter, jobs in turn ---------- */

  interface Interpreter { send(job: string): void; close(): void; onMessage: (m: Message) => void }
  let warm: Promise<Interpreter | string> | null = null, queue: Promise<unknown> = Promise.resolve(), jobs = 0;

  /** Resolves with the reason when Python cannot be loaded. The next call tries again. */
  function interpreter(): Promise<Interpreter | string> {
    if (warm) return warm;
    const mine: Promise<Interpreter | string> = new Promise((resolve) => {
      const id = nonce();
      const fail = (why: string) => { clearTimeout(timer); it.close(); resolve(why); };
      const stop = () => fail("the run was stopped");
      const frame = openFrame(`<!doctype html><html><head>${policy(true)}${bootScript(WORKER_HOST, { nonce: id })}</head><body></body></html>`, id, (m) => {
        if (m.t === "hello") frame.send({ t: "spawn", id: "py", url: dataUrl("python.js", PYTHON_WORKER) });
        else if (m.t === "ready") { clearTimeout(timer); open.delete(stop); resolve(it); }
        else if (m.t === "unavailable") fail(m.detail);
        else if (m.t === "crash") { fail(m.detail); it.onMessage({ t: "fatal", detail: m.detail }); }
        else it.onMessage(m);
      });
      const it: Interpreter = {
        send: (job) => frame.send({ t: "send", id: "py", body: job }),
        close: () => { open.delete(stop); if (warm === mine) warm = null; // a newer one may have taken its place
          frame.send({ t: "stop", id: "py" }); setTimeout(() => frame.close(), 50); },
        onMessage: () => {},
      };
      const timer = setTimeout(() => fail("it took too long to download"), limits.load);
      open.add(stop);
    });
    return warm = mine;
  }

  type JobEnd = { ended: "ok" } | { ended: "timeout" | "crash" | "unavailable"; detail: string };
  function python(job: object, take: (m: Message) => void): Promise<JobEnd> {
    const run = async (): Promise<JobEnd> => {
      const py = await interpreter();
      if (typeof py === "string") return { ended: "unavailable", detail: `Python could not be started in this browser: ${py}` };
      const id = ++jobs;
      return new Promise((resolve) => {
        const finish = (r: JobEnd) => { clearTimeout(timer); open.delete(stop); py.onMessage = () => {}; if (r.ended !== "ok") py.close(); resolve(r); };
        const stop = () => finish({ ended: "timeout", detail: "The run was stopped" });
        const timer = setTimeout(() => finish({ ended: "timeout", detail: `It did not finish within ${limits.python / 1000} seconds` }), limits.python);
        open.add(stop);
        py.onMessage = (m) => {
          if (m.t === "fatal") return finish({ ended: "crash", detail: `Python itself crashed: ${m.detail}` });
          if (m.job !== id) return;
          if (m.t === "broken") return finish({ ended: "crash", detail: m.detail });
          take(m);
          if (m.t === "end" || m.t === "load" || m.t === "inspected") finish({ ended: "ok" });
        };
        py.send(JSON.stringify({ ...job, job: id }));
      });
    };
    const next = queue.then(run, run).catch((e): JobEnd => ({ ended: "crash", detail: errorText(e) }));
    queue = next;
    return next;
  }

  async function pythonUnit(files: FileMap, tests: FileMap): Promise<CheckResult[]> {
    const results: CheckResult[] = [];
    for (const path of Object.keys(tests).filter((p) => /(^|\/)test[^/]*\.py$/.test(p)).sort()) {
      const c = collector(path, (t) => /^test_(R\d+)(?=_|$)/.exec(t.title)?.[1] ?? null);
      const end = await python({ kind: "unit", files, tests, path }, c.take);
      results.push(...from(path, end.ended === "unavailable"
        ? [make("unit", path, null, "skipped", null, end.detail)]
        : c.finish(end.ended === "ok" ? null : { cause: end.ended === "timeout" ? "timeout" : "throw", detail: end.detail })));
    }
    return unique(results);
  }

  interface ProgramRun { i: number; stdout: string; stderr: string; code: number; cause: Cause | null; file: string | null }
  const clip = (s: string, n = 1200) => s.length > n ? `${s.slice(0, n)}\n... (${s.length - n} more characters)` : s;
  const command = (r: CliRun) => ["python main.py", ...r.args.map((a) => /^[\w./:=@+-]+$/.test(a) ? a : JSON.stringify(a))].join(" ");

  /** null when the run did what the check asks. */
  function judge(want: CliRun, got: ProgramRun): { cause: Cause; problem: string } | null {
    // Python's own exit code for a crash is 1, the same as a reported error, so a crash fails whatever was expected.
    const crash = got.cause === "throw" || got.cause === "load" ? got.cause : null;
    if (got.cause === "timeout") return { cause: "timeout", problem: "It did not finish. See the end of stderr." };
    const wrong = [
      ...want.stdoutContains.filter((t) => !got.stdout.includes(t)).map((t) => `stdout does not contain ${JSON.stringify(t)}`),
      ...(want.stdoutLacks ?? []).filter((t) => containsWords(got.stdout, t)).map((t) => `stdout contains ${JSON.stringify(t)}, which must not be printed`),
      ...want.stderrContains.filter((t) => !got.stderr.includes(t)).map((t) => `stderr does not contain ${JSON.stringify(t)}`),
    ];
    if (want.exitCode !== null && want.exitCode !== got.code) wrong.push(`the exit code is ${got.code}, expected ${want.exitCode}`);
    if (crash) wrong.unshift("it ended with an uncaught exception");
    return wrong.length ? { cause: crash ?? "assert", problem: wrong.join("; ") } : null;
  }

  async function cli(files: FileMap, checks: CliCheck[]): Promise<CheckResult[]> {
    const results: CheckResult[] = [];
    for (const c of checks) {
      const say = (status: CheckResult["status"], cause: Cause | null = null, detail = "", file: string | null = null) => results.push(make("cli", c.name, c.requirement, status, cause, detail, file));
      try {
        const runs: ProgramRun[] = [];
        const end = await python({ kind: "cli", files, seed: c.files, runs: c.runs }, (m) => { if (m.t === "run") runs.push(m as unknown as ProgramRun); });
        if (end.ended === "unavailable") { say("skipped", null, end.detail); continue; }
        const label = (i: number) => `${c.runs.length > 1 ? `Run ${i + 1} of ${c.runs.length}: ` : ""}${command(c.runs[i]!)}${c.runs[i]!.stdin ? `\nstdin: ${JSON.stringify(clip(c.runs[i]!.stdin, 300))}` : ""}`;
        const bad = runs.map((r) => ({ r, v: judge(c.runs[r.i]!, r) })).find((x) => x.v);
        if (bad) say("fail", bad.v!.cause, `${label(bad.r.i)}\nProblem: ${bad.v!.problem}\nstdout: ${clip(bad.r.stdout) || "(nothing)"}\nstderr: ${clip(bad.r.stderr, 3000) || "(nothing)"}\nexit code: ${bad.r.code}`, bad.r.file);
        else if (end.ended !== "ok") say("fail", end.ended === "timeout" ? "timeout" : "throw", `${label(Math.min(runs.length, c.runs.length - 1))}\nProblem: ${end.detail}`);
        else say("pass");
      } catch (e) { say("skipped", null, `Not run: ${errorText(e)}`); }
    }
    return unique(results);
  }

  return {
    async inspect(kind, files, plan) {
      if (kind === "web") {
        try { return inspectWeb(files, plan); } catch (e) { return [make("static", "index.html", null, "fail", "load", `The files could not be checked: ${errorText(e)}`)]; }
      }
      const results: CheckResult[] = [];
      const end = await python({ kind: "inspect", files, plan: { files: plan.files.map((f) => ({ path: f.path, exports: f.exports })) } }, (m) => {
        if (m.t === "inspected") for (const r of m.results) results.push(make("static", r.path, null, r.problems.length ? "fail" : "pass", r.load ? "load" : "assert", [...new Set(r.problems)].join("\n"), r.path));
      });
      if (end.ended === "ok") return results;
      return Object.keys(files).filter((p) => p.endsWith(".py")).map((p) => make("static", p, null, end.ended === "unavailable" ? "skipped" : "fail", "load", end.detail, p));
    },
    unit: (kind: Kind, files, tests) => (kind === "web" ? webUnit(files, tests) : pythonUnit(files, tests))
      .catch((e) => Object.keys(tests).flatMap((p) => from(p, [make("unit", p, null, "fail", "load", errorText(e))]))),
    ui,
    cli,
    preview(files) {
      const id = nonce();
      return pageHtml(buildPage(files, { guard: true }), { mode: "preview", key: id });
    },
    async run(files, args, stdin) {
      let got: ProgramRun | null = null;
      const end = await python({ kind: "cli", files, seed: {}, runs: [{ args, stdin }] }, (m) => { if (m.t === "run") got = m as unknown as ProgramRun; });
      const r = got as ProgramRun | null;
      if (r) return { stdout: r.stdout, stderr: r.stderr, exitCode: r.code, timedOut: r.cause === "timeout" };
      return { stdout: "", stderr: end.ended === "ok" ? "The program gave no result" : end.detail, exitCode: end.ended === "timeout" ? 124 : 1, timedOut: end.ended === "timeout" };
    },
    dispose() {
      for (const stop of [...open]) stop();
      void warm?.then((py) => { if (typeof py !== "string") py.close(); });
    },
  };
}

function pageHtml(page: Page, cfg: object): string {
  const shift = PAGE.split("\n").length - 1; // our script pushes the page's own inline scripts down by this many lines
  return page.html(`${policy()}<base href="about:srcdoc">${bootScript(PAGE, { ...cfg, shift, modules: page.modules })}`);
}
