import type { Role, StepPayloads } from "../../lib/types";
import { buildPrompt } from "./build";
import { changePrompt } from "./change";
import { editPrompt } from "./edit";
import { judgePrompt } from "./judge";
import { planPrompt } from "./plan";
import { repairPrompt } from "./repair";
import { reviewPrompt } from "./review";
import type { Prompt } from "./shared";
import { specPrompt } from "./spec";
import { testsPrompt } from "./tests";

export type { Prompt } from "./shared";

const BUILDERS: { [R in Role]: (payload: StepPayloads[R]) => Prompt } = {
  spec: specPrompt, plan: planPrompt, tests: testsPrompt, build: buildPrompt, repair: repairPrompt, judge: judgePrompt, review: reviewPrompt, change: changePrompt, edit: editPrompt,
};

export function promptFor<R extends Role>(role: R, payload: StepPayloads[R]): Prompt {
  return BUILDERS[role](payload);
}
