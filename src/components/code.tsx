import { useEffect, useMemo, useState } from "react";
import type { FileMap } from "@/lib/types";
import { highlight } from "./highlight";

const order = (path: string) => (path.startsWith("tests/") ? 1 : /^[A-Z]+\.md$|^package\.json$|^open-me\.html$/.test(path) ? 2 : 0);
const entry = (p: string) => (/^(index\.html|main\.py)$/.test(p) ? 0 : 1);

export function CodeTab({ files, folder }: { files: FileMap; folder: string }) {
  const paths = Object.keys(files).sort((a, b) => order(a) - order(b) || entry(a) - entry(b) || a.localeCompare(b));
  const [chosen, setChosen] = useState<string | null>(null);
  const path = chosen && chosen in files ? chosen : paths[0];
  const code = path ? files[path] ?? "" : "";
  const tokens = useMemo(() => highlight(path ?? "", code), [path, code]);
  const lines = code.replace(/\n$/, "").split("\n").length;
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  useEffect(() => { setCopied(null); }, [path]);

  async function copy() {
    try { await navigator.clipboard.writeText(code); setCopied("yes"); } catch { setCopied("no"); }
    setTimeout(() => setCopied(null), 4000);
  }
  if (!path) return <p className="empty-panel">No files were finished.</p>;
  return (
    <div className="code">
      <nav aria-label="Files">
        <p className="folder">{folder}/</p>
        <ul>{paths.map((p) => <li key={p}><button type="button" aria-current={p === path ? "true" : undefined} onClick={() => setChosen(p)}>{p}</button></li>)}</ul>
      </nav>
      <div className="code-main">
        <div className="panel-bar">
          <p className="code-path">{path}</p>
          <span className="copy-result" role="status">{copied === "yes" ? "Copied" : copied === "no" ? "Not copied. Select the text instead." : ""}</span>
          <button type="button" className="button small" onClick={copy}>Copy file</button>
        </div>
        <div className="code-scroll" key={path} tabIndex={0} role="region" aria-label={`Contents of ${path}`}>
          <pre className="line-numbers" aria-hidden="true">{Array.from({ length: lines }, (_, i) => i + 1).join("\n")}</pre>
          <pre><code>{tokens.map((t, i) => (t.kind ? <span key={i} className={`t-${t.kind}`}>{t.text}</span> : t.text))}</code></pre>
        </div>
      </div>
    </div>
  );
}
