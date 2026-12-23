import { STAGES, type CheckResult, type FileMap, type Live, type RunState } from "@/lib/types";

const EDIT_STAGES = STAGES.filter((s) => s.id !== "plan").map((s) => ({ ...s, label: { spec: "Plan the change", tests: "Update the tests", build: "Edit the code" }[s.id as string] ?? s.label }));
/** A change has one planning step where a new build has two. */
export const stagesOf = (run: RunState | null) => (run?.edit ? EDIT_STAGES : STAGES);
export const stageIndex = (run: RunState) => stagesOf(run).findIndex((s) => s.id === run.stage);
export const stageLabel = (run: RunState) => stagesOf(run)[stageIndex(run)]?.label ?? "";
export const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
export const finalFiles = (run: RunState): FileMap => run.best?.files ?? run.files;
export const finalResults = (run: RunState): CheckResult[] => run.best?.results ?? run.results;
export const hasSnapshot = (run: RunState) => Object.keys(run.best?.files ?? {}).length > 0;
/** What the download holds, or the code so far when nothing was packaged. */
export const folderFiles = (run: RunState): FileMap => run.output ?? finalFiles(run);
export const zipName = (run: RunState) => `${run.spec?.slug || "softserve"}.zip`;

export function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  return m ? `${m} min ${String(s % 60).padStart(2, "0")} s` : `${s} s`;
}

/** Gemini's daily allowance resets at midnight Pacific. Said in the visitor's own time. */
export function quotaReset(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23" }).formatToParts(now);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const left = 86400 - (n("hour") * 3600 + n("minute") * 60 + n("second"));
  const at = new Date(Math.round((now.getTime() + left * 1000) / 60000) * 60000);
  const time = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return `${time} ${at.toDateString() === now.toDateString() ? "today" : "tomorrow"}`;
}

/** String values of one JSON key in text that may still be arriving. */
function values(text: string, key: string) {
  const found = text.matchAll(new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`, "g"));
  return [...found].map((m) => {
    try { return JSON.parse(`"${m[1]}"`) as string; } catch { return m[1] ?? ""; }
  }).filter(Boolean);
}

function lastFile(text: string) {
  const all = [...text.matchAll(/^=== (?:FILE|EDIT): (.+?) ===$/gm)];
  const last = all.at(-1);
  if (!last) return null;
  const body = text.slice(last.index + last[0].length + 1).replace(/\n=== END (?:FILE|EDIT) ===[\s\S]*$/, "");
  return { path: last[1] ?? "", body };
}

/** One line on what is happening, and the text worth showing for it. JSON is turned into readable lines. */
export function activity(run: RunState, live: Live): { line: string; body: string; code: boolean } {
  const t = live.text;
  const list = (items: string[]) => items.join("\n");
  const file = live.role === "build" || live.role === "repair" || live.role === "edit" || live.role === "tests" ? lastFile(t) : null;
  const logTail = list(run.log.filter((l) => l.stage === run.stage).slice(-8).map((l) => l.text));
  switch (live.role) {
    case "spec": return { line: "Turning your request into requirements", body: list(values(t, "statement")), code: false };
    case "change": return { line: "Working out what has to change", body: list([...values(t, "summary"), ...values(t, "statement")]), code: false };
    case "edit": return file ? { line: `Editing ${file.path}`, body: file.body, code: true } : { line: "Starting on the edits", body: "", code: false };
    case "plan": return { line: "Choosing the files and what each one does", body: list([...values(t, "path").map((p, i) => `${p}  ${values(t, "purpose")[i] ?? ""}`)]), code: false };
    case "tests": return file
      ? { line: `Writing ${file.path}`, body: file.body, code: true }
      : { line: run.edit ? "Writing checks for what is new" : "Writing checks from the spec, before any code exists", body: list(values(t, "name")), code: false };
    case "build": return file ? { line: `Writing ${file.path}`, body: file.body, code: true } : { line: "Starting on the code", body: "", code: false };
    case "repair": return file ? { line: `Fixing ${file.path}`, body: file.body, code: true } : { line: "Working out why a check failed", body: t.replace(/^ROOT CAUSE:\s*/, ""), code: false };
    case "judge": return { line: "Deciding whether a check contradicts the spec", body: list(values(t, "reason")), code: false };
    case "review": return { line: "Reading the finished code for mistakes", body: list(values(t, "problem")), code: false };
  }
  const line = { spec: run.edit ? "Checking the plan for the change" : "Reading your request", plan: "Checking the plan", tests: "Checking the tests", build: "Checking the code", verify: "Running the checks", review: "Checking the review", package: "Putting the folder together" }[run.stage];
  return { line, body: logTail, code: false };
}

/** Splits a command line the way a shell would for plain words and quotes. */
export function splitArgs(line: string): string[] {
  const out: string[] = [];
  for (const m of line.matchAll(/(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|((?:[^\s"'\\]|\\.)+))+/g)) {
    out.push(m[0].replace(/"((?:[^"\\]|\\.)*)"|'([^']*)'|\\(.)/g, (_, d: string | undefined, s: string | undefined, e: string | undefined) => d?.replace(/\\(["\\])/g, "$1") ?? s ?? e ?? ""));
  }
  return out;
}
export const joinArgs = (args: string[]) => args.map((a) => (/^[^\s"'\\]+$/.test(a) ? a : `"${a.replace(/(["\\])/g, "\\$1")}"`)).join(" ");
