import type { Outcome } from "@/lib/engine";
import type { Engine, FileMap, Gates, RunState, Runner, Store } from "@/lib/types";

export type RequirementStatus = Outcome["requirements"][number]["status"];

/** Everything the interface needs from the rest of softserve. page.tsx supplies the one place that builds it. */
export interface UiDeps {
  engine: Engine;
  /** createStore(): the same one the engine saves to. Read once on load, for an unfinished build or the last result. */
  store: Pick<Store, "latest"> & { readonly persistent: boolean };
  /** Runner.preview and Runner.run */
  preview(files: FileMap): string;
  run: Runner["run"];
  readAttachment: Gates["readAttachment"];
  checkRequest: Gates["checkRequest"];
  verdict(run: RunState): Outcome;
  zipFolder(slug: string, files: FileMap): Uint8Array;
  dispose(): void;
}
