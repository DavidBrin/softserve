import { RunElsewhereError, StepError, type Engine, type Live, type LogEntry, type Role, type RunState, type StepErrorKind, type StepOptions, type StepPayloads } from "../types";
import { browserLocks } from "./locks";
import { adopt, ATTEMPTS, editState, enter, MAX_CALLS, newState, patch, sentence, type EngineOptions, type EngineState, type Step, type StepIO, type StepName } from "./state";
import { applyAnswers, askStep, planStep, specStep } from "./steps/spec";
import { redCheckStep, testsStep } from "./steps/tests";
import { buildStep, checkBatchStep } from "./steps/build";
import { verifyStep } from "./steps/verify";
import { judgeStep, repairStep } from "./steps/repair";
import { reviewStep } from "./steps/review";
import { changeStep, editStep } from "./steps/change";
import { packaged, packageStep } from "./steps/package";

const STEPS: Record<StepName, Step> = {
  spec: specStep, ask: askStep, plan: planStep, tests: testsStep, redCheck: redCheckStep, build: buildStep, checkBatch: checkBatchStep,
  verify: verifyStep, repair: repairStep, judge: judgeStep, review: reviewStep, package: packageStep, change: changeStep, edit: editStep,
};
/** Per step. The client has already retried a dropped connection, so that kind waits for the visitor. */
const RETRY_AFTER = [10_000, 30_000];
const RETRIED: StepErrorKind[] = ["busy", "rate", "server"];
/** A change can be short: "add undo". */
export const MIN_CHANGE = 3;
const LIVE_EVERY = 100;
const IDLE: Live = { role: null, model: null, text: "" };
const WROTE: Record<Role, string> = {
  spec: "Spec written", plan: "Plan written", tests: "Tests written", build: "Code written", repair: "Repair written", judge: "Disputed test judged", review: "Code reviewed", change: "Change planned", edit: "Code edited",
};

export function createEngine(deps: EngineOptions): Engine {
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));

  const locks = deps.locks ?? browserLocks;

  let current: EngineState | null = null;
  let live: Live = IDLE;
  /** The one drive allowed to change the run. Anything holding an older one is ignored. */
  let session: AbortController | null = null;
  let retries = 0;
  let retryTimer: unknown = null;
  let liveTimer: unknown = null;
  let liveDirty = false;
  let saving: Promise<unknown> = Promise.resolve();
  /** The run that is already in the store. If it is gone from there, another tab deleted it. */
  let stored: string | null = null;
  let lock: { id: string; held: Promise<(() => Promise<void>) | null> } | null = null;
  let releasing: Promise<unknown> = Promise.resolve();
  const listeners = new Set<(s: RunState | null, live: Live) => void>();

  function tell(fn: (s: RunState | null, live: Live) => void) {
    try { fn(current, live); } catch (e) { console.error(e); }
  }
  const publish = () => { for (const fn of [...listeners]) tell(fn); };

  function setLive(next: Live, urgent: boolean) {
    live = next;
    if (urgent) {
      if (liveTimer !== null) clearTimer(liveTimer);
      liveTimer = null;
      liveDirty = false;
      return publish();
    }
    if (liveTimer !== null) { liveDirty = true; return; }
    publish();
    const tick = () => {
      liveTimer = null;
      if (!liveDirty) return;
      liveDirty = false;
      publish();
      liveTimer = setTimer(tick, LIVE_EVERY);
    };
    liveTimer = setTimer(tick, LIVE_EVERY);
  }

  /** Store work runs in order, and a store that fails never stops a build. */
  function queue(work: () => Promise<unknown>): Promise<unknown> {
    return (saving = saving.then(work).catch(() => undefined));
  }
  function commit(s: EngineState): Promise<unknown> {
    const saved: EngineState = { ...s, updatedAt: Math.max(now(), s.updatedAt) };
    current = saved;
    setLive(IDLE, true);
    return queue(async () => {
      if (stored === saved.id) {
        const there = await deps.store.latest();
        if (there?.id !== saved.id || there.updatedAt > saved.updatedAt) return; // deleted, replaced or overtaken by another tab
      }
      await deps.store.save(saved);
      stored = saved.id;
    });
  }

  /** Taken before a run is driven, and kept while a retry is pending. */
  async function acquire(id: string): Promise<boolean> {
    if (lock?.id !== id) {
      letGo();
      lock = { id, held: releasing.then(() => locks.hold(id)).catch(() => async () => {}) };
    }
    const mine = lock!;
    const ok = await mine.held !== null;
    if (!ok && lock === mine) lock = null;
    return ok;
  }
  /** Frees the run once its last save is done. */
  function letGo() {
    if (!lock) return;
    const { held } = lock;
    lock = null;
    releasing = Promise.all([held, saving, releasing]).then(([release]) => release?.()).catch(() => undefined);
  }
  function halt() {
    session?.abort();
    session = null;
    if (retryTimer !== null) clearTimer(retryTimer);
    retryTimer = null;
  }

  const log: StepIO["log"] = (s, kind: LogEntry["kind"], text) => ({ ...s, log: [...s.log, { at: now(), stage: s.stage, kind, text }] });

  /** Settles with the work, or rejects the moment the run is stopped even if the work never ends. */
  function untilStopped<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const stop = () => reject(new StepError("aborted", "Stopped."));
      if (signal.aborted) stop();
      signal.addEventListener("abort", stop, { once: true });
      work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
    });
  }

  function ioFor(mine: AbortController): StepIO {
    return {
      deps, log,
      wait: (work) => untilStopped(work, mine.signal),
      async call<R extends Role>(s: EngineState, role: R, payload: StepPayloads[R], last: boolean) {
        if (s.calls.length >= MAX_CALLS) throw new Error("The limit of model calls was reached.");
        const mineStill = () => session === mine;
        // Show the stage as soon as its call starts; the saved state still changes only when the step completes.
        if (current && current.stage !== s.stage) current = { ...current, stage: s.stage };
        setLive({ role, model: null, text: "" }, true);
        const opts: StepOptions = {
          signal: mine.signal, strong: last,
          onModel: (model) => { if (mineStill()) setLive({ ...live, model }, true); },
          onText: (text) => { if (mineStill()) setLive({ ...live, text }, false); },
        };
        if (last && s.progress.lastModel) opts.avoid = s.progress.lastModel;
        const { text, truncated, usage } = await untilStopped(deps.call(role, payload, opts), mine.signal);
        const state = log({ ...s, calls: [...s.calls, { role, ...usage }] }, "call", `${WROTE[role]} by ${usage.model} in ${Math.max(1, Math.round(usage.ms / 1000))} s.`);
        return { text, truncated, model: usage.model, state };
      },
    };
  }

  /** Takes steps until the run finishes, asks, pauses or is stopped. */
  async function drive(from: EngineState, isNew = false): Promise<void> {
    halt();
    const mine = session = new AbortController();
    const io = ioFor(mine);
    const running = (r: EngineState): EngineState => ({ ...r, status: "running", pauseReason: null, error: null, retryAt: null });
    let s = running(from);
    if (isNew) void commit(s);
    const ours = await acquire(from.id);
    if (session !== mine) return;
    if (!ours) {
      session = null;
      throw new RunElsewhereError();
    }
    if (!isNew) {
      stored = from.id;
      await saving;
      const there = await deps.store.latest().catch(() => null);
      if (session !== mine) return;
      if (there?.id === from.id && there.updatedAt > from.updatedAt) {
        // Another tab got further with this run. Go on from there.
        const newer = adopt(there);
        if (newer.status === "done" || newer.status === "asking" || newer.status === "failed") {
          current = newer;
          session = null;
          letGo();
          return setLive(IDLE, true);
        }
        s = running(newer);
      }
      void commit(s);
    }
    while (session === mine && s.status === "running") {
      try {
        const next = await STEPS[s.progress.step](s, io);
        if (session !== mine) return;
        retries = 0;
        s = next;
      } catch (e) {
        if (session !== mine) return;
        s = interrupted({ ...s, stage: current?.stage ?? s.stage }, e);
      }
      await commit(s);
    }
    if (session !== mine) return;
    session = null;
    if (retryTimer === null) letGo();
  }

  function interrupted(s: EngineState, e: unknown): EngineState {
    const known = e instanceof Error && e.name === "StepError" ? e as StepError : null;
    const kind: StepErrorKind = known?.kind ?? "server";
    const message = sentence(known?.message || (e instanceof Error ? e.message : String(e)) || "Something went wrong");
    if (kind === "aborted") return { ...s, status: "stopped", pauseReason: null, error: null };
    if ((kind === "region" || kind === "blocked" || kind === "input") && s.best) {
      // There is something to deliver, so a refusal only ends the model's part.
      const what = s.progress.step === "review" ? "The code was not reviewed" : "Repairing stopped here";
      return patch(enter(log(s, "note", `${what}: ${message}`), "package"), { cutOff: message });
    }
    if (kind === "region" || kind === "blocked" || kind === "input") {
      return log({ ...s, status: "failed", pauseReason: kind, error: message }, "note", message);
    }
    const paused: EngineState = { ...s, status: "paused", pauseReason: kind, error: message };
    const delay = RETRIED.includes(kind) ? RETRY_AFTER[retries] : undefined;
    if (delay === undefined) return log(paused, "note", `Paused: ${message}`);
    retries++;
    retryTimer = setTimer(() => {
      retryTimer = null;
      if (current?.status === "paused") void drive(current);
    }, delay);
    return log({ ...paused, retryAt: now() + delay }, "note", `Paused: ${message} Trying again in ${delay / 1000} s.`);
  }

  /** Only one run is kept, so an older one never comes back as "unfinished". */
  const forgetOthers = (keep: string | null) => queue(async () => {
    const old = await deps.store.latest();
    if (old && old.id !== keep) await deps.store.remove(old.id);
  });

  const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `run-${now()}-${Math.random().toString(36).slice(2)}`);

  return {
    async start(message, attachment) {
      if (current?.status === "running" || session) throw new Error("A build is already running.");
      halt();
      retries = 0;
      const checked = deps.gates.checkRequest(message, attachment?.text ?? null);
      const about = attachment && { name: attachment.name, chars: attachment.text.length };
      const fresh = newState(newId(), now(), message, checked.ok ? checked.request : message, about);
      if (!checked.ok) {
        letGo();
        current = { ...fresh, status: "failed", pauseReason: "input", error: checked.message };
        return setLive(IDLE, true);
      }
      void forgetOthers(fresh.id);
      await drive(fresh, true);
    },
    async edit(message, attachment) {
      const old = current;
      if (session || old?.status !== "done" || !old.spec || !old.plan || !old.tests) throw new Error("There is no finished version to change.");
      const checked = deps.gates.checkRequest(message, attachment?.text ?? null, MIN_CHANGE);
      if (!checked.ok) throw new Error(checked.message);
      halt();
      retries = 0;
      const fresh = editState(old, newId(), now(), message, checked.request, attachment && { name: attachment.name, chars: attachment.text.length });
      const driving = drive(fresh, true); // saves the new run first, with the old version inside it
      void queue(() => deps.store.remove(old.id));
      await driving;
    },
    async undo(saved) {
      const from = saved ?? current;
      if (!from?.previous) return;
      if (!await acquire(from.id)) throw new RunElsewhereError();
      halt();
      retries = 0;
      const back = adopt({ ...from.previous, updatedAt: now() });
      void commit(back);
      const done = queue(() => deps.store.remove(from.id));
      letGo();
      await done;
    },
    async answer(answers) {
      if (current?.status === "asking") await drive(applyAnswers(current, answers, { log }));
    },
    stop() {
      halt(); // also cancels a resume that is still waiting for its lock
      if (current && ["running", "paused", "asking"].includes(current.status)) void commit(log({ ...current, status: "stopped", pauseReason: null, error: null, retryAt: null }, "note", "Stopped."));
      letGo();
    },
    async resume(saved) {
      if (current?.status === "running" || session) return;
      retries = 0;
      if (saved && ["asking", "done", "failed"].includes(saved.status)) {
        halt();
        letGo();
        current = adopt(saved);
        stored = saved.id;
        return setLive(IDLE, true);
      }
      const s = saved ? adopt(saved) : current;
      if (!s || s.status === "done" || s.status === "asking") return;
      if (s.status === "failed" && s.pauseReason === "input" && !s.calls.length) return;
      await drive(s.progress.attempt >= ATTEMPTS ? patch(s, { attempt: 0 }) : s);
    },
    async finishNow() {
      const s = current;
      if (!s?.best || session || !["stopped", "paused", "failed"].includes(s.status)) return;
      if (!await acquire(s.id)) throw new RunElsewhereError();
      if (current !== s || session) return;
      halt();
      const saved = commit(packaged(patch(s, { packagedEarly: true }), { log, deps }));
      letGo();
      await saved;
    },
    async clear() {
      halt();
      letGo();
      const id = current && stored === current.id ? current.id : null;
      current = null;
      retries = 0;
      setLive(IDLE, true);
      // Without a saved run of its own, the page is showing the one it found in the store.
      await (id ? queue(() => deps.store.remove(id)) : forgetOthers(null));
    },
    state: () => current,
    subscribe(fn) {
      // Wrapped so that subscribing the same function twice gives two independent subscriptions.
      const listener: typeof fn = (s, l) => fn(s, l);
      listeners.add(listener);
      tell(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
