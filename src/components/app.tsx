"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { STAGES, type Live, type RunState } from "@/lib/types";
import { Composer, type Draft } from "./composer";
import { Building, Log, Questions, Request, SpecReply } from "./conversation";
import type { UiDeps } from "./deps";
import { Machine } from "./machine";
import { Mark } from "./marks";
import { Notice, situation, type Action } from "./notice";
import { Result, useVerdict, verdictText } from "./result";
import { activity, stageIndex, stageLabel, zipName } from "./words";

const QUIET: Live = { role: null, model: null, text: "" };
const EMPTY: Draft = { text: "", attachment: null };
const WAITS = [15, 30, 60, 120, 120]; // seconds before each automatic retry

/** create runs once in the browser, because the runner needs a document. */
export function App({ create }: { create: () => UiDeps }) {
  const [deps, setDeps] = useState<UiDeps | null>(null);
  const [{ run, live }, setView] = useState<{ run: RunState | null; live: Live }>({ run: null, live: QUIET });
  /** A saved run the engine has not loaded: the run is shown, but nothing is working on it. */
  const [saved, setSaved] = useState<RunState | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [storageBroken, setStorageBroken] = useState(false);
  const [said, setSaid] = useState("");
  const sent = useRef<{ request: Draft; id: string | null } | null>(null);
  const starting = useRef(false);
  const downloaded = useRef<string | null>(null);

  useEffect(() => {
    const d = create();
    let gone = false;
    const show = (next: RunState | null, l: Live) => { setView({ run: next, live: l }); setStorageBroken(d.storageFailed()); };
    setDeps(d);
    show(d.engine.state(), QUIET);
    const off = d.engine.subscribe(show);
    if (!d.engine.state()) d.latest().then((s) => { if (!gone && s && !starting.current && !d.engine.state()) setSaved(s); }).catch(() => { if (!gone) setStorageBroken(true); });
    return () => { gone = true; off(); d.dispose(); };
  }, [create]);

  const shown = run ?? saved;
  const reopened = !run && !!saved && saved.status !== "done" && saved.status !== "failed";
  const verdict = useVerdict(deps, shown);
  const elapsed = useElapsed(run);
  const now = shown ? situation(shown, reopened) : null;
  const { retryIn, retried } = useRetry(run, !!now?.retrying, deps);

  // One status region says what changed, once.
  const news = !shown ? ""
    : now ? `${now.title}. ${now.retrying ? "It will retry by itself." : now.body}`
    : shown.status === "asking" ? "There are questions to answer before the build starts."
    : shown.status === "done" && verdict ? `Finished. ${verdictText(verdict)}`
    : shown.status === "running" ? `Step ${stageIndex(shown) + 1} of ${STAGES.length}. ${stageLabel(shown)}.` : "";
  useEffect(() => { if (news) setSaid(news); }, [news]);
  useEffect(() => { if (storageBroken) setSaid("Progress cannot be saved in this browser."); }, [storageBroken]);

  // A file dropped while there is no composer must not replace the page.
  const composing = !shown;
  useEffect(() => {
    if (composing) return;
    const catchFile = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      if (e.type === "drop") setSaid("That file was not used. Attach it when you start a new request.");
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

  const begin = useCallback(async (d: UiDeps, request: Draft) => {
    if (starting.current) return;
    starting.current = true;
    sent.current = { request, id: null };
    setError(null);
    try {
      const going = d.engine.start(request.text, request.attachment);
      window.scrollTo({ top: 0 });
      await going;
    } catch (e) {
      if (!d.engine.state()) { const m = e instanceof Error && e.message ? e.message : "The build could not start. Send it again."; setError(m); setSaid(m); setDraft(request); }
    } finally { starting.current = false; }
  }, []);

  function send() {
    if (!deps) return;
    const check = deps.checkRequest(draft.text, draft.attachment?.text ?? null);
    if (!check.ok) { setError(check.message); setSaid(check.message); document.getElementById("request")?.focus(); return; }
    void begin(deps, draft);
  }

  async function reset(next: Draft) {
    if (!deps) return;
    setDraft(next);
    setError(null);
    const stale = saved;
    setSaved(null);
    try {
      if (deps.engine.state()) await deps.engine.clear();
      if (stale) await deps.forget(stale.id);
    } catch { setStorageBroken(true); }
    setSaid(next.text ? "Your request is back in the box." : "Ready for a new request.");
    requestAnimationFrame(() => { window.scrollTo({ top: 0 }); document.getElementById("request")?.focus(); });
  }

  /** What was sent, as it was sent when this page still knows, or as one text after a reload. */
  function original(r: RunState): Draft {
    if (sent.current && sent.current.request.text === r.message && run) return sent.current.request;
    return { text: r.attachment ? r.request : r.message, attachment: null };
  }

  function download(r: RunState | null) {
    if (!deps || !r?.output) return;
    const url = URL.createObjectURL(new Blob([deps.zip(r) as Uint8Array<ArrayBuffer>], { type: "application/zip" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = zipName(r);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    downloaded.current = r.id;
    setSaid(`${zipName(r)} downloaded.`);
  }

  async function act(a: Action) {
    if (!deps || !shown) return;
    if (a === "retry") { retried(); void deps.engine.resume(); }
    if (a === "stop") deps.engine.stop();
    if (a === "continue") { void deps.engine.resume(run ? undefined : shown); }
    if (a === "restart") void reset(EMPTY);
    if (a === "edit") void reset(original(shown));
    if (a === "again") { const again = original(shown); await reset(again); void begin(deps, again); }
    if (a === "download") { await deps.engine.finishNow(); download(deps.engine.state()); }
  }

  return (
    <div className="layout" data-run={shown ? "yes" : "no"}>
      <Machine run={shown} doing={now?.retrying ? (retryIn === null ? "Waiting for you to retry" : `Retrying in ${retryIn} s`) : run?.status === "running" ? activity(run, live).line : ""} elapsed={elapsed} reopened={reopened} onStop={() => deps?.engine.stop()} />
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
            <Request run={shown} />
            <SpecReply run={shown} verdict={verdict} />
            {now && <><Notice now={now} retryIn={retryIn} onAction={(a) => void act(a)} /><Log run={shown} /></>}
            {!now && shown.status === "asking" && shown.spec && <Questions key={shown.id} questions={shown.spec.questions} onAnswer={(answers) => void deps.engine.answer(answers)} />}
            {!now && shown.status === "running" && <Building run={shown} live={live} />}
            {shown.status === "done" && verdict && (
              <Result key={shown.id} deps={deps} run={shown} verdict={verdict} takeFocus={!!run} onDownload={() => download(shown)}
                onNew={() => { if (downloaded.current === shown.id || window.confirm("You have not downloaded this one. Starting a new request removes it from this browser.")) void reset(EMPTY); }} />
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

/** Counts down to a retry of a busy or dropped step. Waits longer each time and gives up after five. */
function useRetry(run: RunState | null, retrying: boolean, deps: UiDeps | null) {
  const [retryIn, setRetryIn] = useState<number | null>(WAITS[0] ?? null);
  const tries = useRef({ n: 0, calls: -1 });
  const calls = run?.calls.length ?? 0;
  useEffect(() => {
    if (!retrying || !deps) return;
    if (tries.current.calls !== calls) tries.current = { n: 0, calls };
    const wait = WAITS[tries.current.n];
    if (wait === undefined) { setRetryIn(null); return; }
    const due = Date.now() + wait * 1000;
    setRetryIn(wait);
    const timer = setInterval(() => {
      const left = Math.ceil((due - Date.now()) / 1000);
      setRetryIn(Math.max(0, left));
      if (left > 0) return;
      clearInterval(timer);
      tries.current.n += 1;
      void deps.engine.resume();
    }, 250);
    return () => clearInterval(timer);
  }, [retrying, deps, calls]);
  return { retryIn, retried: () => { tries.current.n = 0; } };
}
