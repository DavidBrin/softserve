import { strToU8, zipSync } from "fflate";
import type { FileMap } from "../types";

/** One folder named after the project, with everything inside it. */
export function zipFolder(slug: string, files: FileMap): Uint8Array {
  const folder = slug.replace(/[^a-z0-9-]/gi, "-").replace(/^-+|-+$/g, "") || "software";
  const entries: Record<string, Uint8Array> = {};
  for (const [path, text] of Object.entries(files)) {
    if (path.startsWith("/") || path.includes("\\") || path.split("/").some((part) => part === ".." || part === "")) throw new Error(`Unsafe path: ${path}`);
    entries[`${folder}/${path}`] = strToU8(text);
  }
  return zipSync(entries, { level: 6 });
}
