import { unwatchFile, watchFile, type Stats } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";

export type FileState = { bytes: Uint8Array } | { problem: "missing" | "unreadable" | "too_large" };

const MAX_SIZE = 100 * 1024 * 1024;
const ATTEMPTS = 6;

/**
 * Excel saves by writing a new file and swapping it with the old one, so for a moment the file can
 * be locked or absent. That is why a failure counts only after several attempts.
 */
export async function readState(path: string, pause = 200): Promise<FileState> {
  for (let attempt = 1; ; attempt++) {
    try {
      if ((await stat(path)).size > MAX_SIZE) return { problem: "too_large" };
      return { bytes: new Uint8Array(await readFile(path)) };
    } catch (error) {
      if (attempt < ATTEMPTS) await wait(pause);
      else return { problem: (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unreadable" };
    }
  }
}

/** Calls the listener with the file now and after every change, until the returned function is called. */
export function followFile(path: string, listener: (state: FileState) => void, interval = 700): () => void {
  let latest = 0;
  const send = async () => {
    const run = ++latest;
    const state = await readState(path);
    // A newer change is already being read, or nobody is listening any more
    if (run === latest) listener(state);
  };
  // Checking the time of change works for a swapped file too, where a file system event can be lost
  const onStat = (now: Stats, before: Stats) => {
    if (now.mtimeMs !== before.mtimeMs || now.size !== before.size) void send();
  };
  watchFile(path, { interval }, onStat);
  void send();
  return () => {
    latest = Number.POSITIVE_INFINITY;
    unwatchFile(path, onStat);
  };
}
