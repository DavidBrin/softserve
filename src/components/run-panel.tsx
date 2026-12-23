import { useMemo, useState } from "react";
import type { FileMap, RunState } from "@/lib/types";
import type { UiDeps } from "./deps";
import { finalFiles, finalResults, joinArgs, splitArgs } from "./words";

/** Pre-filled from the first command-line check that passed, with that check's sample files beside the program. */
function example(run: RunState): { args: string; stdin: string; files: FileMap } {
  const passed = new Set(finalResults(run).filter((r) => r.layer === "cli" && r.status === "pass").map((r) => r.id));
  const check = run.tests?.cli.find((c) => passed.has(`cli:${c.name}`) && c.runs.length);
  return { args: joinArgs(check?.runs[0]?.args ?? []), stdin: check?.runs[0]?.stdin ?? "", files: check?.files ?? {} };
}

export function RunTab({ deps, run }: { deps: UiDeps; run: RunState }) {
  const start = useMemo(() => example(run), [run.id]);
  const [args, setArgs] = useState(start.args);
  const [stdin, setStdin] = useState(start.stdin);
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<Awaited<ReturnType<UiDeps["run"]>> | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const samples = Object.keys(start.files);

  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try { setOut(await deps.run({ ...start.files, ...finalFiles(run) }, splitArgs(args), stdin)); }
    catch { setOut(null); setProblem("Python could not start in this browser. Check your connection, then run it again."); }
    setBusy(false);
  }
  const ending = busy ? "Running. The first run also downloads Python, which can take 20 seconds." : problem ?? (out ? (out.timedOut ? "Stopped: it ran past the time limit." : `Finished with exit code ${out.exitCode}.`) : "");

  return (
    <form className="run" onSubmit={go}>
      <div className="run-field">
        <label htmlFor="run-args">Arguments</label>
        <div className="run-command"><code aria-hidden="true">python3 main.py</code><input id="run-args" type="text" value={args} spellCheck={false} autoCapitalize="off" autoCorrect="off" onChange={(e) => setArgs(e.target.value)} /></div>
        {samples.length > 0 && <p className="hint">Sample {samples.length === 1 ? "file" : "files"} you can name here: {samples.join(", ")}</p>}
      </div>
      <div className="run-field">
        <label htmlFor="run-stdin">Input</label>
        <textarea id="run-stdin" rows={3} value={stdin} spellCheck={false} aria-describedby="run-stdin-hint" onChange={(e) => setStdin(e.target.value)} />
        <p className="hint" id="run-stdin-hint">What you would type or pipe in while it runs. Leave it empty if it asks for nothing.</p>
      </div>
      <button type="submit" className="button primary" aria-disabled={busy}>Run</button>
      <div className="run-field">
        <p className="run-label" id="run-out">Output</p>
        <pre className="run-output" tabIndex={0} role="region" aria-labelledby="run-out">{out ? <>{out.stdout}{out.stderr && <span className="stderr">{out.stdout && !out.stdout.endsWith("\n") ? "\n" : ""}{"Errors:\n"}{out.stderr}</span>}{!out.stdout && !out.stderr && "It printed nothing."}</> : "Press Run to see what it prints."}</pre>
        <p className="run-ending" role="status">{ending}</p>
      </div>
    </form>
  );
}
