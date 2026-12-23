import type { RunState } from "@/lib/types";
import type { Outcome } from "@/lib/engine";
import { Log, Status, statusOf } from "./conversation";
import { finalResults, plural } from "./words";

export function ReportTab({ run, verdict }: { run: RunState; verdict: Outcome }) {
  const spec = run.spec;
  if (!spec) return <p className="empty-panel">There is no spec to report on.</p>;
  const results = finalResults(run);
  const excluded = new Set(run.excluded.map((x) => x.id));
  const failures = (id: string) => results.filter((r) => r.requirement === id && r.status === "fail" && !excluded.has(r.id));
  const loose = results.filter((r) => !r.requirement && r.status === "fail" && !excluded.has(r.id));
  // An uncaught error can come with a check that passed. That is worth knowing.
  const remarks = results.filter((r) => r.status === "pass" && r.detail && !excluded.has(r.id));
  const skipped = results.filter((r) => r.status === "skipped").length;
  const unchecked = spec.requirements.filter((r) => statusOf(verdict, r.id) === "not checked");
  const assumptions = spec.requirements.filter((r) => r.assumption);
  const models = [...new Set(run.calls.map((c) => c.model))];
  const name = (id: string) => id.replace(/^\w+:/, "");
  const nothingMissing = !unchecked.length && !run.excluded.length && !skipped && !spec.edgeCases.length && run.reviewed;

  return (
    <div className="report">
      <h3>Requirements</h3>
      <ul className="requirements">
        {spec.requirements.map((r) => (
          <li key={r.id}>
            <div><span>{r.statement}</span>{failures(r.id).map((f) => <p key={f.id} className="why">{f.name}: {f.detail}</p>)}</div>
            <Status status={statusOf(verdict, r.id)} />
          </li>
        ))}
      </ul>
      {loose.length > 0 && <><h3>Other failures</h3><ul>{loose.map((f) => <li key={f.id}>{f.name}: {f.detail}</li>)}</ul></>}

      {remarks.length > 0 && <><h3>Passed, with a remark</h3><ul>{remarks.map((r) => <li key={r.id}>{r.name}: {r.detail}</li>)}</ul></>}

      <h3>What was not checked</h3>
      {nothingMissing ? <p>Every requirement had at least one check, and the review ran. Looks, speed and other browsers were not tested.</p> : (
        <ul>
          {unchecked.map((r) => <li key={r.id}>{r.statement}</li>)}
          {run.excluded.map((x) => <li key={x.id}>The check “{name(x.id)}” was left out because {x.why === "hollow" ? "it passed even with no code" : "it contradicted the spec"}. {x.reason}</li>)}
          {skipped > 0 && <li>{plural(skipped, "check")} did not run or gave no result.</li>}
          {spec.edgeCases.map((e) => <li key={e.input}>Not known to be checked: {e.input}. Expected: {e.expected}.</li>)}
          {!run.reviewed && <li>The finished code was not reviewed.</li>}
          <li>Looks, speed and other browsers were not tested.</li>
        </ul>
      )}

      {run.reviewed && (
        <>
          <h3>Found in review</h3>
          {run.findings.length + (run.changedAfterReview?.length ?? 0) + (run.unmatchedFindings ?? 0) === 0 ? <p>Nothing.</p> : (
            <ul>
              {run.findings.map((f, i) => <li key={i}>{f.problem} <span className="why">In <code>{f.file}</code>. {f.failure}</span></li>)}
              {run.changedAfterReview?.map((f, i) => <li key={`c${i}`}>Changed after the review, and not reviewed again: {f.problem} <span className="why">In <code>{f.file}</code>.</span></li>)}
              {!!run.unmatchedFindings && <li>{plural(run.unmatchedFindings, "finding")} could not be matched to the code and {run.unmatchedFindings === 1 ? "was" : "were"} dropped.</li>}
            </ul>
          )}
        </>
      )}

      <h3>Decisions</h3>
      {spec.decisions.length + (run.plan?.decisions.length ?? 0) === 0 ? <p>None recorded.</p> : (
        <ul>
          {spec.decisions.map((d) => <li key={d.question}>{d.question} <strong>{d.answer}</strong>{d.byUser ? ", your answer." : ", the default."}</li>)}
          {run.plan?.decisions.map((d) => <li key={d.what}>{d.what} <span className="why">{d.why} The alternative was: {d.alternative}</span></li>)}
        </ul>
      )}
      <h3>Assumptions</h3>
      {assumptions.length ? <ul>{assumptions.map((r) => <li key={r.id}>{r.assumption}</li>)}</ul> : <p>None. Every requirement quotes your request.</p>}
      <h3>What it does not do</h3>
      {spec.nonGoals.length ? <ul>{spec.nonGoals.map((g) => <li key={g}>{g}</li>)}</ul> : <p>Nothing was ruled out.</p>}
      <h3>How it was made</h3>
      <p>{plural(run.calls.length, "model call")}, {plural(run.repairRounds, "repair round")}. {models.length > 0 && `Models: ${models.join(", ")}.`}</p>
      <Log run={run} />
    </div>
  );
}
