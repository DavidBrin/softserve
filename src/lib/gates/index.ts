import type { Gates } from "../types";
import { checkCode, inspectWeb } from "./code";
import { checkFindings, parseVerdict } from "./findings";
import { applyRepair, parseFiles, parseRepair } from "./format";
import { checkRequest, readAttachment } from "./intake";
import { batches, checkPlan } from "./plan";
import { checkSpec } from "./spec";
import { makeStubs } from "./stubs";
import { checkTests, uncovered } from "./tests";

export {
  applyRepair, batches, checkCode, checkFindings, checkPlan, checkRequest, checkSpec, checkTests,
  inspectWeb, makeStubs, parseFiles, parseRepair, parseVerdict, readAttachment, uncovered,
};

export const gates: Gates = {
  readAttachment, checkRequest, checkSpec, checkPlan, checkTests, uncovered, makeStubs, batches,
  parseFiles, checkCode, inspectWeb, parseRepair, applyRepair, parseVerdict, checkFindings,
};
