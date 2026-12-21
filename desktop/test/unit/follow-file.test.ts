import { mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { followFile, readState, type FileState } from "../../src/main/follow-file";

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "messy-sheet-"));
});
afterEach(() => rm(folder, { recursive: true }));

const text = (state: FileState | undefined) => (state && "bytes" in state ? new TextDecoder().decode(state.bytes) : state);

test("the file is read at once, after a change, and after Excel swaps it", async () => {
  const file = path.join(folder, "list.csv");
  await writeFile(file, "one");
  const seen: unknown[] = [];
  const stop = followFile(file, (state) => seen.push(text(state)), 30);
  await vi.waitFor(() => expect(seen).toEqual(["one"]));

  await writeFile(file, "second");
  await vi.waitFor(() => expect(seen.at(-1)).toBe("second"));

  const swap = path.join(folder, "~tmp");
  await writeFile(swap, "the third");
  await rename(swap, file);
  await vi.waitFor(() => expect(seen.at(-1)).toBe("the third"));

  stop();
  const count = seen.length;
  await writeFile(file, "nobody listens");
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(seen).toHaveLength(count);
});

test("a file that is not there is missing, a folder cannot be read", async () => {
  expect(await readState(path.join(folder, "no.xlsx"), 1)).toEqual({ problem: "missing" });
  expect(await readState(folder, 1)).toEqual({ problem: "unreadable" });
});
