import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { app, dialog, net, safeStorage, type BrowserWindow } from "electron";
import type { DatabaseRecord, Problem, Target, Value, WriteResult, Writing } from "../shared/api";
import { saveBackup } from "./backup";
import { checkTarget, documentId, listDocuments, toRecord, writeDocuments, type Connection, type StoredDocument } from "./firestore";
import { createTokenSource, parseKey, type GoogleKey } from "./google-key";

const BACKUPS = "Messy Sheet backups";
const keyFile = () => path.join(app.getPath("userData"), "firestore-key.bin");
/** Only while developing, so that tests never need a real database. */
const emulator = () => (app.isPackaged ? undefined : process.env.FIRESTORE_EMULATOR_HOST);

let connection: Connection | null = null;
let lastRead: { target: Target; documents: StoredDocument[] } | null = null;

const messageOf = (error: unknown) => {
  const text = error instanceof Error ? error.message : String(error);
  return text.includes("net::") ? "There is no connection to Google. Check the internet." : text;
};

function connect(key: GoogleKey): Connection {
  const request: typeof fetch = (input, init) => net.fetch(input as string, { ...init, signal: AbortSignal.timeout(60_000) });
  const local = emulator();
  return {
    address: local ? `http://${local}` : "https://firestore.googleapis.com",
    project: key.project_id,
    token: local ? async () => "owner" : createTokenSource(key, request),
    request,
  };
}

/** Windows ties the encryption to the user, macOS keeps it in the keychain. Linux can be without either. */
async function canEncrypt(): Promise<boolean> {
  if (process.platform === "linux" && safeStorage.getSelectedStorageBackend() === "basic_text") return false;
  return safeStorage.isAsyncEncryptionAvailable();
}

export async function project(): Promise<string | null> {
  if (connection) return connection.project;
  try {
    const { result } = await safeStorage.decryptStringAsync(await readFile(keyFile()));
    const key = parseKey(result);
    if (key) connection = connect(key);
  } catch {
    // No key yet, or it was copied from another computer and cannot be decrypted here
  }
  return connection?.project ?? null;
}

export async function chooseKey(window: BrowserWindow): Promise<{ project: string } | Problem | null> {
  const { canceled, filePaths } = await dialog.showOpenDialog(window, {
    title: "Service account key",
    filters: [{ name: "Service account key", extensions: ["json"] }],
    properties: ["openFile", "dontAddToRecent"],
  });
  const [file] = filePaths;
  if (canceled || !file) return null;
  const key = parseKey(await readFile(file, "utf8").catch(() => ""));
  if (!key) return { problem: "This file is not a service account key." };
  if (!(await canEncrypt())) return { problem: "This computer has no safe place for a key, so it was not saved." };
  await writeFile(keyFile(), await safeStorage.encryptStringAsync(JSON.stringify({ type: "service_account", ...key })));
  connection = connect(key);
  lastRead = null;
  return { project: key.project_id };
}

export async function forgetKey(): Promise<void> {
  connection = null;
  lastRead = null;
  await rm(keyFile(), { force: true });
}

export async function readRecords(input: unknown): Promise<DatabaseRecord[] | Problem> {
  const { database, collection } = (input ?? {}) as Partial<Target>;
  if (typeof database !== "string" || typeof collection !== "string") return { problem: "Name a collection." };
  const target = { database, collection };
  const mistake = checkTarget(target);
  if (mistake) return { problem: mistake };
  if (!(await project()) || !connection) return { problem: "Choose a key first." };
  try {
    lastRead = { target, documents: await listDocuments(connection, target) };
    return lastRead.documents.map(toRecord);
  } catch (error) {
    return { problem: messageOf(error) };
  }
}

const isSame = (before: readonly StoredDocument[], now: readonly StoredDocument[]) => {
  const times = new Map(before.map(({ name, updateTime }) => [name, updateTime]));
  return before.length === now.length && now.every(({ name, updateTime }) => times.get(name) === updateTime);
};

const isValues = (values: unknown): values is Record<string, Value> =>
  typeof values === "object" &&
  values !== null &&
  Object.keys(values).length > 0 &&
  Object.values(values).every((value) => ["string", "number", "boolean"].includes(typeof value));

function isWriting(input: unknown, known: ReadonlySet<string>): input is Writing {
  const { create, update } = (input ?? {}) as Partial<Writing>;
  return (
    Array.isArray(create) &&
    Array.isArray(update) &&
    create.length + update.length > 0 &&
    create.every(isValues) &&
    update.every((item) => known.has(item?.id) && isValues(item?.values))
  );
}

export async function writeRecords(window: BrowserWindow, input: unknown): Promise<WriteResult> {
  if (!connection || !lastRead) return { problem: "Compare with the database first.", written: 0, backup: null };
  const { target, documents: before } = lastRead;
  if (!isWriting(input, new Set(before.map(documentId)))) {
    return { problem: "There is nothing to write.", written: 0, backup: null };
  }
  // The question comes from here and not from the page, so nothing is written without the user
  const { response } = await dialog.showMessageBox(window, {
    type: "warning",
    title: "Write to Firestore",
    message: `Write to "${target.collection}" in the project "${connection.project}"?`,
    detail: `Records to change: ${input.update.length}\nNew records: ${input.create.length}\n\nA backup of the collection is saved first.`,
    buttons: ["Write", "Cancel"],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  if (response !== 0) return null;

  let backup: string | null = null;
  try {
    const now = await listDocuments(connection, target);
    lastRead = { target, documents: now };
    if (!isSame(before, now)) return { changed: now.map(toRecord) };
    const folder = path.join(app.getPath("documents"), BACKUPS);
    backup = await saveBackup(folder, connection.project, target, now);
    const { written, error } = await writeDocuments(connection, target, input, now);
    if (error !== undefined) return { problem: messageOf(error), written, backup: path.basename(backup) };
    return { written, backup: path.basename(backup) };
  } catch (error) {
    return { problem: messageOf(error), written: 0, backup: backup && path.basename(backup) };
  }
}
