type Kind = "done" | "now" | "later" | "skipped" | "passed" | "failed" | "not checked" | "alert" | "file" | "remove";
const shape: Record<Kind, React.ReactNode> = {
  done: <path d="M3 8.5 6.5 12 13 4.5" />,
  passed: <path d="M3 8.5 6.5 12 13 4.5" />,
  failed: <path d="M4 4 12 12 M12 4 4 12" />,
  "not checked": <path d="M3 8 H13" />,
  skipped: <path d="M3 8 H13" />,
  now: <circle cx="8" cy="8" r="4.5" fill="currentColor" />,
  later: <circle cx="8" cy="8" r="3.5" />,
  alert: <path d="M8 2.5 V9.5 M8 12.4 V13.2" />,
  file: <path d="M4 1.8 H9.5 L12.5 5 V14.2 H4 Z M9.3 2 V5.2 H12.4" />,
  remove: <path d="M4 4 12 12 M12 4 4 12" />,
};
export function Mark({ kind }: { kind: Kind }) {
  return <svg className={`mark mark-${kind.replace(" ", "-")}`} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">{shape[kind]}</svg>;
}
