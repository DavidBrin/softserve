import type { CheckLayer, CheckResult, Snapshot } from "../types";

const GROUPS: CheckLayer[][] = [["static"], ["boot"], ["unit"], ["ui", "cli"]];

/** Checks in this group that did not pass. A group that never ran at all is worse than any that did. */
function trouble(results: CheckResult[], layers: CheckLayer[]): number {
  const group = results.filter((r) => layers.includes(r.layer));
  if (group.length && group.every((r) => r.status === "skipped")) return Number.MAX_SAFE_INTEGER;
  return group.filter((r) => r.status !== "pass").length;
}

/** Sort order, best first: negative when `a` is better, positive when it is worse, 0 when equal. */
export function compareSnapshots(a: Snapshot, b: Snapshot): number {
  const unverified = Number(a.results.length === 0) - Number(b.results.length === 0);
  if (unverified) return unverified;
  for (const layers of GROUPS) {
    const difference = trouble(a.results, layers) - trouble(b.results, layers);
    if (difference) return difference;
  }
  return 0;
}
