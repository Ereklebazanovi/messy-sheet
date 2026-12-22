import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Target } from "../shared/api";
import type { StoredDocument } from "./firestore";

/** Saves the whole collection before a change and reads the file back, because a backup that cannot be read is none. */
export async function saveBackup(
  folder: string,
  project: string,
  target: Target,
  documents: readonly StoredDocument[],
  now = new Date(),
): Promise<string> {
  const place = `${project} ${target.collection}`.replace(/[^\p{L}\p{N} _-]/gu, "-");
  const file = path.join(folder, `${place} ${now.toISOString().replace(/[:.]/g, "-")}.json`);
  const content = { project, ...target, savedAt: now.toISOString(), documents };
  await mkdir(folder, { recursive: true });
  // "wx" never replaces an older backup
  await writeFile(file, JSON.stringify(content, null, 1), { flag: "wx" });
  if (!isDeepStrictEqual(JSON.parse(await readFile(file, "utf8")), content)) throw new Error("The backup is damaged.");
  return file;
}
