"use client";
import { useEffect, useRef, useState } from "react";
import { MIN_CHANGE } from "@/lib/engine";
import { RunElsewhereError, type Live, type RunState } from "@/lib/types";
import { Composer, type Draft } from "./composer";
import { Building, Log, Questions, Requests, SpecReply } from "./conversation";
import type { UiDeps } from "./deps";
import { Machine } from "./machine";
import { Mark } from "./marks";
import { Notice, situation, type Action } from "./notice";
import { Result, useVerdict } from "./result";
import { activity, stageIndex, stageLabel, stagesOf, zipName } from "./words";

const QUIET: Live = { role: null, model: null, text: "" };
const EMPTY: Draft = { text: "", attachment: null };

/** create runs once in the browser, because the runner needs a document. */
export function App({ create }: { create: () => UiDeps }) {
  const [deps, setDeps] = useState<UiDeps | null>(null);
  const [{ run, live }, setView] = useState<{ run: RunState | null; live: Live }>({ run: null, live: QUIET });
  /** An unfinished build from an earlier visit. It is shown, but nothing works on it until the visitor says so. */
  const [saved, setSaved] = useState<RunState | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [elsewhere, setElsewhere] = useState(false);
  const [storageBroken, setStorageBroken] = useState(false);
  const [said, setSaid] = useState("");
  const sent = useRef<Draft | null>(null);
  const loaded = useRef<string | null>(null);
  const downloaded = useRef<string | null>(null);

  useEffect(() => {
    const d = create();
    let gone = false;
    const show = (next: RunState | null, l: Live) => { setView({ run: next, live: l }); setStorageBroken(!d.store.persistent); };
    setDeps(d);
    const off = d.engine.subscribe(show);
    d.store.latest().then((last) => {
      if (gone) return;
      setStorageBroken(!d.store.persistent);
      if (!last || d.engine.state()) return;
      // Nothing can be done with this one but write it again, so give the text back instead of a dead end.
      if (last.status === "failed" && last.pauseReason === "region" && !last.previous) { setDraft((now) => (now.text || now.attachment ? now : original(last))); return; }
      if (last.status === "done" || last.status === "failed" || last.status === "asking") { loaded.current = last.id; void d.engine.resume(last); }
      else setSaved(last);
    }).catch(() => { if (!gone) setStorageBroken(true); });
    return () => { gone = true; off(); d.dispose(); };
  }, [create]);

  const shown = run ?? saved;
  const reopened = !run && !!saved;
  const verdict = useVerdict(deps, shown);
  const elapsed = useElapsed(run);
  const now = shown ? situation(shown, reopened, elsewhere) : null;
  const retryIn = useCountdown(now?.retrying ? run?.retryAt ?? null : null);

  // One status region says what changed, once.
  const news = !shown ? ""
    : now ? `${now.title}. ${now.retrying ? "It will retry by itself." : now.body}`
    : shown.status === "asking" ? "There are questions to answer before the build starts."
    : shown.status === "done" && verdict ? `${shown.endedEarly ? "Ended early" : "Finished"}. ${verdict.headline}`
    : shown.status === "running" ? `Step ${stageIndex(shown) + 1} of ${stagesOf(shown).length}. ${stageLabel(shown)}.` : "";
  useEffect(() => { if (news) setSaid(news); }, [news]);
  useEffect(() => { if (storageBroken) setSaid("Progress cannot be saved in this browser."); }, [storageBroken]);

  // A file dropped while there is no composer must not replace the page.
  const composing = !shown || shown.status === "done";
  useEffect(() => {
    if (composing) return;
    const catchFile = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      if (e.type === "drop") setSaid("That file was not used. Attach it when this has finished.");
    };
    window.addEventListener("dragover", catchFile);
    window.addEventListener("drop", catchFile);
    return () => { window.removeEventListener("dragover", catchFile); window.removeEventListener("drop", catchFile); };
  }, [composing]);

  // Pressing Stop, Continue or Send removes the button that had focus.
  const talk = useRef<HTMLElement>(null);
  useEffect(() => {
    if (shown?.status === "running" && (document.activeElement === document.body || !document.activeElement)) talk.current?.focus({ preventScroll: true });
  }, [shown?.status, composing]);

  /** Only a refusal to start rejects. Everything after that arrives through subscribe. */
  function send() {
    if (!deps) return;
    const check = deps.checkRequest(draft.text, draft.attachment?.text ?? null);
    if (!check.ok) { setError(check.message); setSaid(check.message); document.getElementById("request")?.focus(); return; }
    sent.current = draft;
    setError(null);
    deps.engine.start(draft.text, draft.attachment).catch((e: unknown) => {
      const message = e instanceof Error && e.message ? e.message : "The build could not start. Send it again.";
      setDraft(draft);
      setError(message);
      setSaid(message);
    });
    setDraft(EMPTY); // the same box asks for changes once this is finished
    window.scrollTo({ top: 0 });
  }

  function change() {
    if (!deps) return;
    const empty = !draft.text.trim() && !draft.attachment;
    const check = deps.checkRequest(draft.text, draft.attachment?.text ?? null, MIN_CHANGE);
    if (!check.ok) {
      const message = empty ? "Say what should change, or attach a file that does." : check.message;
      setError(message);
      setSaid(message);
      document.getElementById("change")?.focus();
      return;
    }
    sent.current = draft;
    setError(null);
    deps.engine.edit(draft.text, draft.attachment).catch((e: unknown) => {
      const message = e instanceof Error && e.message ? e.message : "The change could not start. Send it again.";
      setDraft(draft);
      setError(message);
      setSaid(message);
    });
    setDraft(EMPTY);
    window.scrollTo({ top: 0 });
  }

  /** Back to the version before the change, with the text of the change in the box so it can be reworded. */
  function back(r: RunState) {
    if (!deps) return;
    const next = original(r);
    setElsewhere(false);
    setError(null);
    deps.engine.undo(r).then(() => { setSaved(null); setDraft(next); setSaid("Back to the version before. Your change is in the box."); }).catch(refused);
  }

  function reset(next: Draft) {
    if (!deps) return;
    setDraft(next);
    setError(null);
    setSaved(null);
    deps.engine.clear().catch(() => setStorageBroken(true));
    setSaid(next.text ? "Your request is back in the box." : "Ready for a new request.");
    requestAnimationFrame(() => { window.scrollTo({ top: 0 }); document.getElementById("request")?.focus(); });
  }

  /** What was sent, as it was sent when this page still knows, or as one text after a reload. */
  function original(r: RunState): Draft {
    if (sent.current?.text === r.message) return sent.current;
    return { text: r.attachment ? r.request : r.message, attachment: null };
  }

  function download(r: RunState | null) {
    if (!deps || !r?.output) return;
    const url = URL.createObjectURL(new Blob([deps.zipFolder(r.spec?.slug || "softserve", r.output) as Uint8Array<ArrayBuffer>], { type: "application/zip" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = zipName(r);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    downloaded.current = r.id;
    setSaid(`${zipName(r)} downloaded.`);
  }

  /** The engine refuses only when another tab is already working on this build. */
  const refused = (e: unknown) => { if (e instanceof RunElsewhereError) setElsewhere(true); else throw e; };
  function resume(from?: RunState) {
    setElsewhere(false);
    deps?.engine.resume(from).catch(refused);
  }

  async function act(a: Action) {
    if (!deps || !shown) return;
    if (a === "retry" || a === "again") resume();
    if (a === "stop") deps.engine.stop();
    if (a === "continue") resume(run ? undefined : shown);
    if (a === "restart") reset(EMPTY);
    if (a === "back" || (a === "edit" && shown.previous)) back(shown);
    else if (a === "edit") reset(original(shown));
    if (a === "download") { setElsewhere(false); await deps.engine.finishNow().then(() => download(deps.engine.state()), refused); }
  }

  return (
    <div className="layout" data-run={shown ? "yes" : "no"}>
      <Machine run={shown} doing={now?.retrying ? (retryIn === null ? "Waiting for you to retry" : `Retrying in ${retryIn} s`) : run?.status === "running" ? activity(run, live).line : ""} elapsed={elapsed} reopened={reopened} stoppable={!!run && (run.status === "running" || !!now?.retrying)} onStop={() => deps?.engine.stop()} />
      <main ref={talk} tabIndex={-1}>
        {storageBroken && <p className="storage" data-situation="storage"><Mark kind="alert" />Progress cannot be saved in this browser. Keep this tab open until you have downloaded the result.</p>}
        {!shown && (
          <>
            <div className="intro">
              <h2>Describe a small program and get the code in a folder</h2>
              <p>AI agents write a spec, tests and code, then run it and fix what fails. You try the result here and download it. It makes web pages and Python commands.</p>
            </div>
            <Composer deps={deps} draft={draft} setDraft={setDraft} error={error} setError={setError} announce={setSaid} onSend={send} />
          </>
        )}
        {shown && deps && (
          <>
            <Requests run={shown} />
            <SpecReply run={shown} verdict={verdict} />
            {now && <><Notice now={now} retryIn={retryIn} onAction={(a) => void act(a)} /><Log run={shown} /></>}
            {!now && shown.status === "asking" && shown.spec && <Questions key={shown.id} questions={shown.spec.questions} onAnswer={(answers) => deps.engine.answer(answers).catch(refused)} />}
            {!now && shown.status === "running" && <Building run={shown} live={live} />}
            {shown.status === "done" && verdict && (
              <Result key={shown.id} deps={deps} run={shown} verdict={verdict} takeFocus={loaded.current !== shown.id} onDownload={() => download(shown)}
                onNew={() => { if (downloaded.current === shown.id || window.confirm("You have not downloaded this one. Starting a new request removes it from this browser.")) reset(EMPTY); }}
                onUndo={() => { if (window.confirm("Go back to the version before this change? This version is removed from this browser.")) back(shown); }}>
                <Composer deps={deps} draft={draft} setDraft={setDraft} error={error} setError={setError} announce={setSaid} onSend={change} change={shown.spec?.kind ?? "web"} />
              </Result>
            )}
          </>
        )}
      </main>
      <p role="status" className="sr">{said}</p>
    </div>
  );
}

/** Time spent working on this run. Pauses do not count; a reopened run starts from its recorded model time. */
function useElapsed(run: RunState | null) {
  const [ms, setMs] = useState(0);
  const total = useRef({ id: "", ms: 0 });
  const id = run?.id, running = run?.status === "running";
  useEffect(() => {
    if (!run || !id) return;
    if (total.current.id !== id) {
      const age = Date.now() - run.createdAt;
      total.current = { id, ms: age < 5000 ? age : run.calls.reduce((sum, c) => sum + c.ms, 0) };
    }
    setMs(total.current.ms);
    if (!running) return;
    const from = Date.now(), before = total.current.ms;
    const tick = () => { total.current.ms = before + Date.now() - from; setMs(total.current.ms); };
    const timer = setInterval(tick, 1000);
    return () => { tick(); clearInterval(timer); };
  }, [id, running]);
  return ms;
}

/** Seconds until the engine's own retry, or null when none is coming. */
function useCountdown(at: number | null) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (at === null) { setLeft(null); return; }
    const tick = () => setLeft(Math.max(0, Math.ceil((at - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [at]);
  return at === null ? null : left ?? Math.max(0, Math.ceil((at - Date.now()) / 1000));
}
