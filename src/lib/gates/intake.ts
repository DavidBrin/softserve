import type { Gates, IntakeProblem } from "../types";
import { lf } from "./shared";

const MIN = 12;
const MAX = 24_000;
const MAX_BYTES = 200 * 1024;
const EXTENSIONS = /\.(txt|md|markdown|json|yaml|yml|csv)$/i;
const n = (x: number) => x.toLocaleString("en-US");
const reject = (problem: IntakeProblem, message: string) => ({ ok: false as const, problem, message });

export const readAttachment: Gates["readAttachment"] = (files) => {
  if (files.length > 1) return reject("too-many-files", `Attach one file only (you added ${files.length}).`);
  const file = files[0];
  if (!file) return reject("empty", "No file was attached.");
  const { name, bytes } = file;
  if (!EXTENSIONS.test(name))
    return reject("wrong-type", `"${name}" is not a supported type. Attach a .txt, .md, .markdown, .json, .yaml, .yml or .csv file.`);
  if (bytes.length === 0) return reject("empty-file", `"${name}" is empty.`);
  if (bytes.length > MAX_BYTES)
    return reject("too-long", `"${name}" is ${n(Math.ceil(bytes.length / 1024))} KB. The limit is ${n(MAX)} characters.`);
  const notText = (why: string) => reject("not-text", `"${name}" is not a plain text file: ${why}. Save it as UTF-8 and attach it again.`);
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) return notText("it is UTF-16");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); // the decoder drops a BOM
  } catch {
    return notText("it is not valid UTF-8");
  }
  if (/[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(text)) return notText("it contains binary characters");
  if (!text.trim()) return reject("empty-file", `"${name}" has only blank space.`);
  if (text.length > MAX) return reject("too-long", `"${name}" has ${n(text.length)} characters. The limit is ${n(MAX)}.`);
  return { ok: true, name, text };
};

export const checkRequest: Gates["checkRequest"] = (message, attachmentText, min = MIN) => {
  const request = [message, attachmentText ?? ""].map((s) => lf(s).trim()).filter(Boolean).join("\n\n");
  if (!request) return reject("empty", "Say what you would like built, or attach a file that does.");
  if (request.length < min)
    return reject("too-short", `That is only ${request.length} characters. Describe what you want in at least ${min}.`);
  if (request.length > MAX)
    return reject("too-long", `Your request has ${n(request.length)} characters, attachment included. The limit is ${n(MAX)}.`);
  return { ok: true, request };
};
