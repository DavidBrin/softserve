import type { Engine, FileMap, Gates, RunState, Runner } from "@/lib/types";

export type RequirementStatus = "passed" | "failed" | "not checked";
export interface VerdictView { passed: number; total: number; byRequirement: Record<string, RequirementStatus> }

/** Everything the interface needs from the rest of softserve. page.tsx supplies the one place that builds it. */
export interface UiDeps {
  engine: Engine;
  /** Runner.preview */
  preview(files: FileMap): string;
  /** Runner.run */
  run: Runner["run"];
  readAttachment: Gates["readAttachment"];
  checkRequest: Gates["checkRequest"];
  /** Store.latest: read once on load, to offer an unfinished build or show the last result again. */
  latest(): Promise<RunState | null>;
  /** Store.remove, for a saved run the engine never loaded. */
  forget(id: string): Promise<void>;
  /** The same rule the packaged report uses, so the page and REPORT.md never disagree. */
  verdict(run: RunState): VerdictView;
  /** Called only when run.output is set. */
  zip(run: RunState): Uint8Array;
  /** True once saving has failed. Read after every engine update. */
  storageFailed(): boolean;
  dispose(): void;
}
