import { useEffect, useMemo, useRef, useState } from "react";
import type { RunState } from "@/lib/types";
import { CodeTab } from "./code";
import type { Outcome } from "@/lib/engine";
import type { UiDeps } from "./deps";
import { PreviewTab } from "./preview";
import { ReportTab } from "./report";
import { RunTab } from "./run-panel";
import { finalResults, folderFiles, zipName } from "./words";

export function Result({ deps, run, verdict, takeFocus, onDownload, onNew, onUndo, children }: {
  deps: UiDeps; run: RunState; verdict: Outcome; takeFocus: boolean; onDownload: () => void; onNew: () => void; onUndo: () => void;
  /** The box for asking for a change. */
  children: React.ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!takeFocus) return;
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "start" });
  }, [takeFocus]);

  const web = run.spec?.kind !== "python";
  const files = folderFiles(run);
  const failed = verdict.requirements.filter((r) => r.status === "failed").length;
  const unchecked = verdict.requirements.filter((r) => r.status === "not checked").length;
  const rest = [failed && `${failed} failed`, unchecked && `${unchecked} ${unchecked === 1 ? "was" : "were"} not checked`].filter(Boolean).join(" and ");
  const serious = run.reviewed ? run.findings.filter((f) => f.severity === "high").length : 0;
  const before = new Set(run.previous ? finalResults(run.previous).filter((r) => r.status === "pass").map((r) => r.id) : []);
  const broken = finalResults(run).filter((r) => r.status === "fail" && before.has(r.id)).length;
  const tabs = [
    { id: "preview", label: web ? "Preview" : "Run", body: web ? <PreviewTab deps={deps} run={run} /> : <RunTab deps={deps} run={run} /> },
    { id: "code", label: "Code", body: <CodeTab files={files} folder={run.spec?.slug ?? ""} /> },
    { id: "report", label: "Report", body: <ReportTab run={run} verdict={verdict} /> },
  ];

  return (
    <section className="result" aria-labelledby="verdict">
      <div className="verdict">
        <h2 id="verdict" ref={heading} tabIndex={-1}>{verdict.headline}</h2>
        {rest && unchecked < verdict.total && <p className="verdict-rest">{rest}. The report says which.</p>}
        {broken > 0 && <p className="verdict-rest">{broken === 1 ? "A check" : `${broken} checks`} that passed before this change now {broken === 1 ? "fails" : "fail"}. You can undo the change, or ask for a fix below.</p>}
        {serious > 0 && <p className="verdict-rest">The review found {serious === 1 ? "a serious problem that is" : `${serious} serious problems that are`} still there. The report says {serious === 1 ? "what it is" : "what they are"}.</p>}
        {run.endedEarly === "calls" && <p>The build stopped at its limit of 24 model calls. This is the best version it reached.</p>}
        {run.endedEarly === "build" && <p>Some of the code never arrived whole. This is what was finished.</p>}
        <p>{unchecked < verdict.total ? "The checks were written by the same AI, so try it yourself too." : "Try it yourself before you rely on it."}</p>
        <div className="actions">
          <button type="button" className="button primary download" disabled={!run.output} onClick={onDownload}>Download {zipName(run)}</button>
          <button type="button" className="button" onClick={onNew}>Start a new request</button>
          {run.previous && <button type="button" className="button" onClick={onUndo}>Undo this change</button>}
        </div>
        <p className="how-to-run">{web && !files["open-me.html"] ? "Unzip it and follow README.md to open it." : web ? <>Unzip it and double-click <code>open-me.html</code> to use it.</> : <>Unzip it and run <code>python3 main.py</code> inside the folder.</>}</p>
      </div>
      {children}
      <Tabs tabs={tabs} />
    </section>
  );
}

function Tabs({ tabs }: { tabs: { id: string; label: string; body: React.ReactNode }[] }) {
  const [active, setActive] = useState(tabs[0]?.id);
  const row = useRef<HTMLDivElement>(null);
  function key(e: React.KeyboardEvent) {
    const at = tabs.findIndex((t) => t.id === active);
    const to = { ArrowRight: (at + 1) % tabs.length, ArrowLeft: (at + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setActive(tabs[to]?.id);
    row.current?.querySelectorAll<HTMLElement>("[role=tab]")[to]?.focus();
  }
  return (
    <div className="workspace">
      <div className="tabs" role="tablist" aria-label="The software" ref={row} onKeyDown={key}>
        {tabs.map((t) => <button key={t.id} type="button" role="tab" id={`tab-${t.id}`} aria-controls={`panel-${t.id}`} aria-selected={t.id === active} tabIndex={t.id === active ? 0 : -1} onClick={() => setActive(t.id)}>{t.label}</button>)}
      </div>
      {tabs.map((t) => <div key={t.id} role="tabpanel" id={`panel-${t.id}`} aria-labelledby={`tab-${t.id}`} hidden={t.id !== active} className="panel">{t.body}</div>)}
    </div>
  );
}

export function useVerdict(deps: UiDeps | null, run: RunState | null): Outcome | null {
  const ready = !!run?.spec && (run.status === "done" || (run.best?.results ?? run.results).length > 0);
  return useMemo(() => (deps && run && ready ? deps.verdict(run) : null), [deps, run, ready, run?.updatedAt]);
}
