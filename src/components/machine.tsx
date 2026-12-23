import { STAGES, type RunState } from "@/lib/types";
import { Mark } from "./marks";
import { Swirl, type SwirlState } from "./swirl";
import { clock, stageIndex, stagesOf } from "./words";

/** The appliance: nameplate, the cone being filled, and the seven steps. On a phone it is a strip along the top. */
export function Machine({ run, doing, elapsed, reopened, stoppable, onStop }: { run: RunState | null; doing: string; elapsed: number; reopened: boolean; stoppable: boolean; onStop: () => void }) {
  const stages = stagesOf(run);
  const at = run ? stageIndex(run) : -1;
  const done = run?.status === "done";
  const state: SwirlState = !run ? "idle"
    : done ? (run.endedEarly ? "cut-short" : "done")
    : reopened ? "halted"
    : run.status === "running" ? "pouring"
    : run.status === "asking" ? "waiting" : "halted";
  const layers = !run ? 0 : done ? (run.endedEarly ? 6 : 7) : STAGES.findIndex((s) => s.id === run.stage);
  const step = !run ? "" : done ? (run.endedEarly ? "Ended early" : "Finished") : `Step ${at + 1} of ${stages.length}`;
  const condition = !run || done || (run.status === "running" && !reopened) ? "" : run.status === "asking" ? "Waiting for you" : run.status === "failed" ? "Failed" : run.status === "paused" && !reopened ? "Paused" : "Stopped";

  return (
    <aside className="machine" data-run={run ? "yes" : "no"} aria-label="Build progress">
      <h1 className="nameplate">softserve</h1>
      <div className="bay"><Swirl layers={layers} state={state} /></div>
      {run && (
        <div className="readout">
          <p className="step">{step}{!done && <span className="step-name">{stages[at]?.label}</span>}</p>
          <p className="time">{condition || (done ? "" : clock(elapsed))}</p>
        </div>
      )}
      {doing && <p className="doing">{doing}</p>}
      {stoppable && <button type="button" className="button machine-stop" onClick={onStop}>Stop</button>}
      <ol className="stages">
        {stages.map((s, i) => {
          const skipped = done && s.id === "review" && !run?.reviewed;
          const status = skipped ? "skipped" : done || i < at ? "done" : i === at ? "now" : "later";
          return (
            <li key={s.id} data-status={status} aria-current={status === "now" ? "step" : undefined}>
              <Mark kind={status} />
              <span>{s.label}</span>
              {status === "done" && <span className="sr">, done</span>}
              {status === "skipped" && <span className="stage-note">not finished</span>}
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
