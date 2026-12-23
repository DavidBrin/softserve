import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { Live, Question, RunState } from "@/lib/types";
import type { Outcome } from "@/lib/engine";
import type { RequirementStatus } from "./deps";
import { Mark } from "./marks";
import { activity, plural } from "./words";

/** Everything asked for so far: the first request, then each change. */
export function Requests({ run }: { run: RunState }) {
  return [...(run.turns ?? []), run].map((t, i) => (
    <section key={i} className="request" aria-label={i === 0 ? "Your request" : `Change ${i}`}>
      <p>{t.message || "See the attached file."}</p>
      {t.attachment && <p className="request-file"><Mark kind="file" />{t.attachment.name}, {t.attachment.chars.toLocaleString("en-US")} characters</p>}
    </section>
  ));
}

function ChangeReply({ run }: { run: RunState }) {
  const edit = run.edit!;
  if (!edit.summary) return null; // still being planned
  const touched = run.spec?.requirements.filter((r) => edit.requirements.includes(r.id)) ?? [];
  return (
    <section className="reply spec">
      <h2>{run.status === "done" ? "What changed" : "What I will change"}</h2>
      <p className="spec-summary">{edit.summary}</p>
      {touched.length > 0 && run.status !== "done" && <><h3>New or different</h3><ul>{touched.map((r) => <li key={r.id}>{r.statement}{r.assumption && <> (assumed: {r.assumption})</>}</li>)}</ul></>}
    </section>
  );
}

export const statusOf = (verdict: Outcome, id: string): RequirementStatus => verdict.requirements.find((r) => r.id === id)?.status ?? "not checked";

export function Status({ status }: { status: RequirementStatus }) {
  const words = { passed: "Passed", failed: "Failed", "not checked": "Not checked" }[status];
  return <span className="status" data-status={status}><Mark kind={status} />{words}</span>;
}

export function SpecReply({ run, verdict }: { run: RunState; verdict: Outcome | null }) {
  const spec = run.spec;
  if (!spec) return null;
  if (run.edit && run.status !== "done") return <ChangeReply run={run} />;
  const assumptions = spec.requirements.filter((r) => r.assumption);
  const body = (
    <>
      <p className="spec-summary"><strong>{spec.title}</strong>, {spec.kind === "web" ? "a web page" : "a Python command-line program"}. {spec.summary}</p>
      <h3>It must do this</h3>
      <ul className="requirements">
        {spec.requirements.map((r) => <li key={r.id}><span>{r.statement}</span>{verdict && <Status status={statusOf(verdict, r.id)} />}</li>)}
      </ul>
      {assumptions.length > 0 && <><h3>Assumed, because you did not say</h3><ul>{assumptions.map((r) => <li key={r.id}>{r.assumption}</li>)}</ul></>}
      {spec.nonGoals.length > 0 && <><h3>It will not do this</h3><ul>{spec.nonGoals.map((g) => <li key={g}>{g}</li>)}</ul></>}
      {spec.decisions.length > 0 && <><h3>Settled</h3><ul>{spec.decisions.map((d) => <li key={d.question}>{d.question} <strong>{d.answer}</strong>{!d.byUser && " (default)"}</li>)}</ul></>}
    </>
  );
  if (run.status === "done") return (
    <>
      {run.edit && <ChangeReply run={run} />}
      <details className="reply spec"><summary>What was asked for: {plural(spec.requirements.length, "requirement")}</summary>{body}</details>
    </>
  );
  return <section className="reply spec"><h2>What I will build</h2>{body}</section>;
}

export function Questions({ questions, onAnswer }: { questions: Question[]; onAnswer: (answers: Record<string, string>) => void }) {
  const [picked, setPicked] = useState<Record<string, number>>(() => Object.fromEntries(questions.map((q) => [q.id, q.defaultIndex])));
  const [other, setOther] = useState<Record<string, string>>({});
  const [missing, setMissing] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const prefix = useId();
  useEffect(() => { heading.current?.focus(); }, []);

  function send(e: React.FormEvent) {
    e.preventDefault();
    if (sent) return;
    const answers: Record<string, string> = {};
    for (const q of questions) {
      const i = picked[q.id] ?? q.defaultIndex;
      const text = i === -1 ? (other[q.id] ?? "").trim() : q.options[i];
      if (!text) {
        setMissing(q.id);
        document.getElementById(`${prefix}${q.id}-text`)?.focus();
        return;
      }
      answers[q.id] = text;
    }
    setSent(true);
    onAnswer(answers);
  }

  return (
    <form className="reply questions" onSubmit={send}>
      <h2 ref={heading} tabIndex={-1}>{questions.length === 1 ? "One question before I build" : `${questions.length} questions before I build`}</h2>
      <p>The likely answers are already picked. Change any that are wrong.</p>
      {questions.map((q) => {
        const name = `${prefix}${q.id}`;
        return (
          <fieldset key={q.id} aria-describedby={q.why ? `${name}-why` : undefined}>
            <legend>{q.question}</legend>
            {q.why && <p id={`${name}-why`} className="why">{q.why}</p>}
            {q.options.map((o, i) => (
              <label key={i} className="option"><input type="radio" name={name} checked={picked[q.id] === i} onChange={() => { setPicked({ ...picked, [q.id]: i }); setMissing(null); }} /><span>{o}</span></label>
            ))}
            <div className="option-other">
              <label className="option"><input type="radio" name={name} checked={picked[q.id] === -1} onChange={() => setPicked({ ...picked, [q.id]: -1 })} /><span>Something else</span></label>
              <input
                type="text" id={`${name}-text`} aria-label={`Your answer: ${q.question}`} maxLength={300} value={other[q.id] ?? ""}
                aria-invalid={missing === q.id || undefined} aria-describedby={missing === q.id ? `${name}-missing` : undefined}
                onChange={(e) => { setOther({ ...other, [q.id]: e.target.value }); setPicked({ ...picked, [q.id]: -1 }); setMissing(null); }}
              />
            </div>
            {missing === q.id && <p id={`${name}-missing`} className="error" role="alert"><Mark kind="alert" />Type your answer, or pick one of the options above.</p>}
          </fieldset>
        );
      })}
      <button type="submit" className="button primary" disabled={sent}>Build it</button>
    </form>
  );
}

/** Follows new text only while the reader is at the bottom. */
function LivePane({ body, code }: { body: string; code: boolean }) {
  const pane = useRef<HTMLPreElement>(null);
  const following = useRef(true);
  const left = useRef(0);
  const [behind, setBehind] = useState(false);
  useLayoutEffect(() => {
    const el = pane.current;
    if (!el || !following.current) return;
    // The scroll event comes a frame late. If the pane is above where it was left, the reader has already moved it.
    if (el.scrollTop < left.current - 4 && el.scrollHeight - el.scrollTop - el.clientHeight >= 24) {
      following.current = false;
      setBehind(true);
      return;
    }
    el.scrollTop = el.scrollHeight;
    left.current = el.scrollTop;
  }, [body]);
  return (
    <div className="live">
      <pre
        ref={pane} tabIndex={0} role="region" aria-label="What is being written" data-code={code}
        onScroll={(e) => {
          const el = e.currentTarget;
          following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
          setBehind(!following.current);
        }}
      >{body || "Nothing written in this step yet."}</pre>
      {behind && <button type="button" className="button live-latest" onClick={() => { following.current = true; setBehind(false); if (pane.current) { pane.current.scrollTop = pane.current.scrollHeight; left.current = pane.current.scrollTop; pane.current.focus({ preventScroll: true }); } }}>Show the latest</button>}
    </div>
  );
}

export function Building({ run, live }: { run: RunState; live: Live }) {
  const now = activity(run, live);
  return (
    <section className="reply building">
      <h2>{run.edit ? "Changing it" : "Building"}</h2>
      <p className="estimate">{run.edit ? "Usually about a minute." : "Usually 1 to 3 minutes."} Keep this tab open; you can come back if it closes.</p>
      <p className="activity">{now.line}</p>
      <LivePane body={now.body} code={now.code} />
      <Log run={run} />
    </section>
  );
}

export function Log({ run }: { run: RunState }) {
  if (!run.log.length) return <div className="log log-empty" />;
  return (
    <details className="log">
      <summary>Build log, {plural(run.log.length, "entry", "entries")}</summary>
      <ol>{run.log.map((l, i) => <li key={i}><time dateTime={new Date(l.at).toISOString()}>{new Date(l.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</time><span>{l.kind === "gate-fail" ? "Problem: " : ""}{l.text}</span></li>)}</ol>
    </details>
  );
}
