import { useEffect, useMemo, useRef, useState } from "react";
import type { RunState } from "@/lib/types";
import type { UiDeps } from "./deps";
import { finalFiles } from "./words";

export function PreviewTab({ deps, run }: { deps: UiDeps; run: RunState }) {
  const files = finalFiles(run);
  const page = useMemo(() => { try { return files["index.html"] ? deps.preview(files) : null; } catch { return null; } }, [deps, files]);
  const [starts, setStarts] = useState(0);
  const [large, setLarge] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const moved = useRef(false);

  // The same dialog is shown in place or over the page, so the running app keeps its state.
  useEffect(() => {
    const el = dialog.current;
    if (!el || (!moved.current && !large)) return;
    moved.current = true;
    if (el.open) el.close();
    if (large) el.showModal(); else el.setAttribute("open", "");
    toggle.current?.focus({ preventScroll: true });
  }, [large]);

  if (page === null) return <p className="empty-panel">There is no page to show. The code that was finished is in the Code tab.</p>;
  return (
    <dialog ref={dialog} open className="preview" role={large ? "dialog" : "group"} aria-label="Preview of the software" data-large={large} onCancel={(e) => { e.preventDefault(); setLarge(false); }}>
      <div className="panel-bar">
        <p>This is running in your browser.</p>
        <button type="button" className="button small" onClick={() => setStarts(starts + 1)}>Restart</button>
        <button type="button" className="button small" ref={toggle} onClick={() => setLarge(!large)}>{large ? "Make smaller" : "Open larger"}</button>
      </div>
      <iframe key={starts} title={`${run.spec?.title ?? "Software"} preview`} sandbox="allow-scripts allow-forms" srcDoc={page} />
    </dialog>
  );
}
