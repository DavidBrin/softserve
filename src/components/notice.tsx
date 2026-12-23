import { useEffect, useRef } from "react";
import type { RunState } from "@/lib/types";
import { Mark } from "./marks";
import { hasSnapshot, quotaReset } from "./words";

export type Action = "retry" | "stop" | "continue" | "download" | "restart" | "edit" | "again" | "back";
export interface Situation { id: string; title: string; body: string; actions: Action[]; retrying?: boolean }

export const LABELS: Record<Action, string> = {
  retry: "Retry now", stop: "Stop", continue: "Continue", download: "Download what exists", restart: "Start over", edit: "Edit request", again: "Try again", back: "Back to the last version",
};

/** The situations table in SPEC section 7. Null means there is nothing to say. */
export function situation(run: RunState, reopened: boolean, elsewhere = false): Situation | null {
  const s = plain(run, reopened, elsewhere);
  if (!s || !run.previous || s.id === "elsewhere" || s.retrying) return s;
  // The finished version is still there, so the way out is back to it and never a fresh start.
  const actions: Action[] = [...s.actions.filter((a) => a !== "restart"), "back"];
  const safe = "The version before it is safe.";
  switch (s.id) {
    case "failed": return { ...s, title: "This change could not be made", body: `${s.body} ${safe}`, actions };
    case "stopped": return { ...s, title: "You stopped this change", actions };
    case "reopened": return { ...s, title: "You have an unfinished change", actions };
    case "region": return { ...s, body: `softserve runs on that free tier, so it cannot make this change here. ${safe}`, actions };
    default: return { ...s, actions };
  }
}

function plain(run: RunState, reopened: boolean, elsewhere = false): Situation | null {
  const what: Action[] = hasSnapshot(run) ? ["download"] : [];
  if (elsewhere) return { id: "elsewhere", title: "This build is running in another tab", body: "Go to that tab to follow it, or close it and continue here.", actions: ["continue"] };
  if (reopened) return { id: "reopened", title: "You have an unfinished build", body: "Everything up to the last finished step was saved in this browser.", actions: ["continue", "restart"] };
  if (run.status === "failed") {
    switch (run.pauseReason) {
      case "region": return { id: "region", title: "Google's free tier is not available where you are", body: "softserve runs on that free tier, so it cannot build for you here. Your request is above if you want to copy it.", actions: [] };
      case "blocked": return { id: "blocked", title: "Gemini declined this request", body: "Its safety filter turned it down. Reword the request and send it again.", actions: ["edit", ...what] };
      case "input": return { id: "input", title: "There is a problem with this request", body: run.error ?? "The request could not be read. Change it and send it again.", actions: ["edit", ...what] };
    }
    return { id: "failed", title: what.length ? "This build failed" : "This could not be turned into a workable plan", body: run.error ?? "The answers kept failing the same checks.", actions: ["edit", "again", ...what] };
  }
  const stopped: Situation = { id: "stopped", title: "You stopped this build", body: "Everything finished so far is kept. Continue picks up at the same step.", actions: ["continue", ...what, "restart"] };
  if (run.status === "stopped") return stopped;
  if (run.status !== "paused") return null;
  switch (run.pauseReason) {
    case "quota": return { id: "quota", title: "Today's free allowance is used up", body: `It resets at ${quotaReset()}. Everything so far is kept: reload this page after that to continue.`, actions: [...what, "restart"] };
    case "network": return { id: "network", title: "The connection dropped", body: "Everything so far is kept.", actions: ["retry", "stop"], retrying: true };
    case "server": return { id: "server", title: "The softserve server did not answer properly", body: `${run.error ? `It said: ${run.error} ` : ""}Everything so far is kept.`, actions: ["retry", "stop"], retrying: true };
    case "rate": return { id: "rate", title: "Too many requests in a short time", body: "Everything so far is kept.", actions: ["retry", "stop"], retrying: true };
    case "busy": return { id: "busy", title: "Gemini is busy", body: "Everything so far is kept.", actions: ["retry", "stop"], retrying: true };
    default: return stopped;
  }
}

export function Notice({ now, retryIn, onAction }: { now: Situation; retryIn: number | null; onAction: (a: Action) => void }) {
  const box = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // The button that was pressed may have just been removed. Give the keyboard somewhere to be.
  useEffect(() => { if (document.activeElement === document.body || !document.activeElement) heading.current?.focus({ preventScroll: true }); }, [now.id]);
  // Nothing more happens until the visitor chooses, so bring the choice into view.
  useEffect(() => { if (!now.retrying) box.current?.scrollIntoView({ block: "nearest" }); }, [now.id, now.retrying]);
  return (
    <section ref={box} className="reply notice" data-situation={now.id}>
      <h2 ref={heading} tabIndex={-1}><Mark kind="alert" />{now.title}</h2>
      <p>{now.body}{now.retrying && <span className="retry-in"> {retryIn === null ? "It did not recover by itself. Retry when you are ready." : retryIn > 0 ? `Retrying in ${retryIn} s.` : "Retrying now."}</span>}</p>
      {now.actions.length > 0 && <div className="actions">{now.actions.map((a, i) => <button key={a} type="button" className={i === 0 ? "button primary" : "button"} onClick={() => onAction(a)}>{LABELS[a]}</button>)}</div>}
    </section>
  );
}
