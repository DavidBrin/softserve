import type { FileMap, Finding, Gates } from "../types";
import { cleanPath, fail, isObj, lf, readJson, str } from "./shared";

export const parseVerdict: Gates["parseVerdict"] = (raw) => {
  const json = readJson(raw);
  if ("error" in json || !isObj(json.value)) return null;
  const upheld = String(json.value.upheld).toLowerCase();
  if (upheld !== "true" && upheld !== "false") return null;
  return { upheld: upheld === "true", reason: str(json.value.reason) };
};

/** The quote as it appears in the file: exact, or the same lines with different indentation. */
function locate(text: string, quote: string): string | null {
  const wanted = lf(quote).trim();
  if (!wanted) return null;
  if (text.includes(wanted)) return wanted;
  const lines = text.split("\n");
  const want = wanted.split("\n").map((l) => l.trim());
  const at = lines.findIndex((_, i) => want.every((w, j) => lines[i + j]?.trim() === w));
  return at < 0 ? null : lines.slice(at, at + want.length).join("\n").trim();
}

export const checkFindings: Gates["checkFindings"] = (raw, files: FileMap, spec) => {
  const json = readJson(raw);
  if ("error" in json) return fail([json.error]);
  const items = Array.isArray(json.value) ? json.value : isObj(json.value) ? json.value.findings : undefined;
  if (!Array.isArray(items)) return fail(['Reply with {"findings": [...]}; use an empty list if there is nothing to report.']);
  const notes: string[] = [];
  const value: Finding[] = [];
  const ids = new Set(spec.requirements.map((r) => r.id));
  for (const item of items.filter(isObj)) {
    const named = cleanPath(str(item.file));
    const file = files[named] !== undefined ? named : Object.keys(files).find((p) => p.endsWith(`/${named}`));
    const quote = file ? locate(lf(files[file]!), typeof item.quote === "string" ? item.quote : "") : null;
    const problem = str(item.problem);
    if (!file || !quote || !problem) {
      notes.push(`Dropped a finding whose quote is not in ${named || "any file"}: ${problem}`);
      continue;
    }
    const requirement = str(item.requirement).toUpperCase();
    value.push({
      file, quote, problem, failure: str(item.failure),
      requirement: ids.has(requirement) ? requirement : null,
      severity: str(item.severity).toLowerCase() === "high" ? "high" : "low",
    });
  }
  return { value, problems: [], notes };
};
