import type { ModelFailure } from "./wire";

const KEY = "softserve.models";
const BUSY_MS = 2 * 60_000;

const PACIFIC = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23" });
const DAY = 86_400_000;

/** Milliseconds since midnight on a Pacific wall clock. */
function pacificTimeOfDay(at: number): number {
  const part = (type: string) => Number(PACIFIC.formatToParts(at).find((p) => p.type === type)?.value ?? 0);
  return ((part("hour") * 60 + part("minute")) * 60 + part("second")) * 1000 + (at % 1000);
}

/** When Gemini's daily quotas reset. Correct on the days the clocks change, too. */
export function nextPacificMidnight(now: number): number {
  const guess = now + DAY - pacificTimeOfDay(now);
  const off = pacificTimeOfDay(guess);
  return off === 0 ? guess : off < DAY / 2 ? guess - off : guess + DAY - off;
}

type Entry = { until: number; why: ModelFailure["why"] };

/** Which models failed lately, kept across reloads where the browser allows it. */
export function skipMemory(storage: Pick<Storage, "getItem" | "setItem"> | null) {
  let entries: Record<string, Entry> = {};
  try {
    const saved: unknown = JSON.parse(storage?.getItem(KEY) ?? "{}");
    if (saved && typeof saved === "object") {
      for (const [model, e] of Object.entries(saved as Record<string, Partial<Entry> | null>)) {
        if (typeof e?.until === "number" && (e.why === "busy" || e.why === "quota")) entries[model] = { until: e.until, why: e.why };
      }
    }
  } catch { /* unreadable or blocked: start empty */ }
  return {
    remember(failed: ModelFailure[], now: number) {
      if (!failed.length) return;
      for (const { model, why } of failed) {
        const known = entries[model];
        if (why === "busy" && known?.why === "quota" && known.until > now) continue;
        entries[model] = { why, until: why === "quota" ? nextPacificMidnight(now) : now + BUSY_MS };
      }
      try { storage?.setItem(KEY, JSON.stringify(entries)); } catch { /* memory still works */ }
    },
    active(now: number, why: ModelFailure["why"]): string[] {
      return Object.entries(entries).filter(([, e]) => e.why === why && e.until > now).map(([model]) => model);
    },
  };
}
