import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { UiDeps } from "./deps";
import { Mark } from "./marks";

export interface Attachment { name: string; text: string }
export interface Draft { text: string; attachment: Attachment | null }

const MAX_BYTES = 200 * 1024;
const MAX_CHARS = 24_000;
const ACCEPT = ".txt,.md,.markdown,.json,.yaml,.yml,.csv";

const EXAMPLES = [
  { name: "Split a bill", text: "A page that splits a restaurant bill. I type the total, pick a tip of 10, 15 or 20 percent, and set how many people are paying. It shows what each person owes, rounded up to the cent, and tells me if the total is not a number." },
  { name: "Track habits", text: "A habit tracker on one page. I add habits, tick them off for today, and see how many days in a row I have kept each one. It should remember everything when I close the tab, and let me delete a habit." },
  { name: "Summarise a CSV in Python", text: "A Python command that reads a CSV file of expenses with date, category and amount columns, and prints the total for each category from largest to smallest. Add an option to show only one month. If a row has a bad amount, skip it and say which line it was." },
];

export function Composer({ deps, draft, setDraft, error, setError, announce, onSend, change }: {
  deps: UiDeps | null;
  draft: Draft;
  setDraft: (d: Draft) => void;
  error: string | null;
  setError: (e: string | null) => void;
  announce: (text: string) => void;
  onSend: () => void;
  /** Asks for a change to the finished version instead of a new program. */
  change?: "web" | "python";
}) {
  const id = change ? "change" : "request";
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const latest = useRef(draft);
  latest.current = draft;

  useLayoutEffect(() => {
    const grow = () => {
      const el = box.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight + 2}px`;
    };
    grow();
    window.addEventListener("resize", grow);
    return () => window.removeEventListener("resize", grow);
  }, [draft.text]);

  async function attach(files: File[]) {
    if (!deps || !files.length) return;
    const fail = (message: string) => { setError(message); announce(message); };
    const big = files.length === 1 && files[0] && files[0].size > MAX_BYTES ? files[0] : null;
    if (big) return fail(`${big.name} is ${Math.ceil(big.size / 1024)} KB. Attach a file of 200 KB or less, or paste the part that matters.`);
    try {
      const read = await Promise.all(files.map(async (f) => ({ name: f.name, bytes: files.length > 1 ? new Uint8Array() : new Uint8Array(await f.arrayBuffer()) })));
      const result = deps.readAttachment(read);
      if (!result.ok) return fail(result.message);
      setError(null);
      setDraft({ ...latest.current, attachment: { name: result.name, text: result.text } });
      announce(`${result.name} attached.`);
    } catch {
      fail("That file could not be read. Check that it still exists, then attach it again.");
    }
  }
  const attachNow = useRef(attach);
  attachNow.current = attach;

  useEffect(() => {
    let leaving: ReturnType<typeof setTimeout>;
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      clearTimeout(leaving);
      setDragging(true);
    };
    const leave = () => { clearTimeout(leaving); leaving = setTimeout(() => setDragging(false), 120); };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(false);
      void attachNow.current([...(e.dataTransfer?.files ?? [])]);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      clearTimeout(leaving);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);

  const count = draft.text.length + (draft.attachment?.text.length ?? 0);

  return (
    <div className="start" data-change={change}>
      <form className="composer" data-dragging={dragging} onSubmit={(e) => { e.preventDefault(); onSend(); }}>
        <label htmlFor={id}>{change ? "What should change?" : "What should it do?"}</label>
        <div className="composer-box" data-error={error ? "yes" : "no"}>
          <textarea
            id={id} ref={box} rows={change ? 2 : 4} value={draft.text}
            placeholder={change === "python" ? "Add an option that sorts the output, largest first." : change ? "Add a button that clears everything, and make the numbers bigger." : "A page that times my tea. I pick green, black or herbal, it counts down, and it tells me when to take the bag out."}
            aria-describedby={error ? `${id}-error file-rules` : "file-rules"} aria-invalid={error ? true : undefined}
            onChange={(e) => { setDraft({ ...draft, text: e.target.value }); if (error) setError(null); }}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
              e.preventDefault();
              onSend();
            }}
            onPaste={(e) => {
              const files = [...e.clipboardData.files];
              if (!files.length || e.clipboardData.getData("text/plain")) return;
              e.preventDefault();
              void attach(files);
            }}
          />
          {draft.attachment && (
            <div className="chip">
              <Mark kind="file" />
              <span className="chip-name">{draft.attachment.name}</span>
              <span className="chip-size">{draft.attachment.text.length.toLocaleString("en-US")} characters</span>
              <button type="button" aria-label={`Remove ${draft.attachment.name}`} onClick={() => { setDraft({ ...draft, attachment: null }); setError(null); announce("File removed."); box.current?.focus(); }}><Mark kind="remove" /></button>
            </div>
          )}
          <div className="composer-row">
            <input ref={picker} type="file" accept={ACCEPT} hidden data-testid="file" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; void attach(files); }} />
            <button type="button" className="button" aria-describedby="file-rules" onClick={() => picker.current?.click()}>Attach</button>
            <span id="file-rules" className="file-rules">One .txt, .md, .json, .yaml or .csv file, up to 200 KB</span>
            <button type="submit" className={change ? "button" : "button primary"}>{change ? "Change it" : "Send"}</button>
          </div>
          {dragging && <div className="drop-note">Drop the file to attach it</div>}
        </div>
        {error && <p id={`${id}-error`} className="error"><Mark kind="alert" />{error}</p>}
        {count > 20_000 && <p className="count" data-over={count > MAX_CHARS}>{count.toLocaleString("en-US")} of 24,000 characters used</p>}
      </form>
      {!change && <div className="examples">
        <p id="examples-label">Or start from an example and change it:</p>
        <ul aria-labelledby="examples-label">
          {EXAMPLES.map((x) => (
            <li key={x.name}><button type="button" className="example" onClick={() => {
              setDraft({ ...draft, text: x.text });
              setError(null);
              const el = box.current;
              el?.focus();
              requestAnimationFrame(() => el?.setSelectionRange(x.text.length, x.text.length));
            }}>{x.name}</button></li>
          ))}
        </ul>
      </div>}
      {!change && <p className="privacy">Google may read and train on what you send. Leave out anything private.</p>}
    </div>
  );
}
