import { packageRun } from "../package";
import type { EngineState, Step, StepIO } from "../state";

export const packageStep: Step = async (s, io) => packaged(s, io);

export function packaged(s0: EngineState, io: Pick<StepIO, "log" | "deps">): EngineState {
  const best = s0.best ?? { files: s0.files, results: s0.results, label: "unfinished" };
  let s: EngineState = { ...s0, stage: "package", best, files: best.files, results: best.results };
  let single: string | null = null;
  if (s.spec?.kind === "web" && io.deps.singleFile) {
    try { single = io.deps.singleFile(best.files, s.spec.title); } catch { s = io.log(s, "note", "The single-file copy could not be made."); }
  }
  s = io.log({ ...s, status: "done", pauseReason: null, error: null, retryAt: null }, "gate-pass", "Folder packaged.");
  return { ...s, output: packageRun(s, single) };
}
