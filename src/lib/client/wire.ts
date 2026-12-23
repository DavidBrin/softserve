import type { StepErrorKind, StepUsage } from "../types";

/** A model the server gave up on. "quota" lasts until midnight Pacific, "busy" for two minutes. */
export interface ModelFailure { model: string; why: "busy" | "quota" }

/** Events of POST /api/step. `failed` lists every model given up on so far in this call. */
export type StepEvent =
  | { type: "model"; model: string; failed: ModelFailure[] }
  | { type: "text"; delta: string }
  | { type: "done"; truncated: boolean; usage: StepUsage }
  | { type: "error"; kind: StepErrorKind; message: string; failed: ModelFailure[] };
