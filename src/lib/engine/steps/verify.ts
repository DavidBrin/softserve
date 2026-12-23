import type { CheckResult } from "../../types";
import { settle } from "../settle";
import { byLayer, fail, failuresOf, hashSuite, plural, type EngineState, type KnownTest, type Step } from "../state";

export const verifyStep: Step = async (s0, io) => {
  const spec = s0.spec!, plan = s0.plan!, tests = s0.tests!, files = s0.files;
  const { runner } = io.deps;
  const s: EngineState = { ...s0, stage: s0.progress.reviewing ? "review" : "verify" };
  if (hashSuite(tests) !== s.testsHash) {
    const best = s.best && { ...s.best, results: [] };
    return fail({ ...s, results: [], best }, "The tests changed after they were written, so no result can be trusted.");
  }
  const excluded = new Set(s.excluded.map((e) => e.id));
  const ui = spec.kind === "web" ? tests.ui.filter((c) => !excluded.has(`ui:${c.name}`)) : [];
  const cli = spec.kind === "python" ? tests.cli.filter((c) => !excluded.has(`cli:${c.name}`)) : [];

  const results: CheckResult[] = [...await io.wait(runner.inspect(spec.kind, files, plan))];
  const loads = !results.some((r) => r.status === "fail" && r.cause === "load");
  if (loads) {
    if (Object.keys(tests.files).length) results.push(...await io.wait(runner.unit(spec.kind, files, tests.files)));
    if (spec.kind === "web") results.push(...await io.wait(runner.ui(files, ui)));
    else if (cli.length) results.push(...await io.wait(runner.cli(files, cli)));
  }

  // A check that was expected and gave no result must not disappear from the count.
  const seen = new Set(results.map((r) => r.id));
  const expected: { layer: CheckResult["layer"]; test: KnownTest }[] = [
    ...(spec.kind === "web" ? [{ layer: "boot" as const, test: { id: "boot:start", name: "start", requirement: null, file: null } }] : []),
    ...s.progress.unitTests.map((test) => ({ layer: "unit" as const, test })),
    ...ui.map((c) => ({ layer: "ui" as const, test: { id: `ui:${c.name}`, name: c.name, requirement: c.requirement, file: null } })),
    ...cli.map((c) => ({ layer: "cli" as const, test: { id: `cli:${c.name}`, name: c.name, requirement: c.requirement, file: null } })),
  ];
  for (const { layer, test } of expected) {
    if (!seen.has(test.id)) results.push({ ...test, layer, status: "skipped", cause: null, detail: loads ? "It gave no result." : "Not run, because the code did not load." });
  }

  const counted = results.filter((r) => !excluded.has(r.id)).sort(byLayer);
  const failed = failuresOf(counted);
  const skipped = counted.filter((r) => r.status === "skipped").length;
  const text = failed.length
    ? `${failed.length} of ${plural(counted.length, "check")} failed: ${failed.slice(0, 3).map((r) => r.name).join("; ")}${failed.length > 3 ? "; ..." : ""}.`
    : `${counted.length - skipped} of ${plural(counted.length, "check")} passed.`;
  const logged = io.log(s, failed.length || skipped ? "gate-fail" : "gate-pass", skipped ? `${text} ${skipped} did not run.` : text);
  return settle(logged, counted, io);
};
