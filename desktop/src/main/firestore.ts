import { randomBytes } from "node:crypto";
import type { DatabaseRecord, Target, Value, Writing } from "../shared/api";

/** A document as Firestore sends it. It is kept whole, so that a backup loses nothing. */
export interface StoredDocument {
  name: string;
  fields?: Record<string, StoredValue>;
  createTime: string;
  updateTime: string;
}
type StoredValue = Record<string, unknown>;

export interface Connection {
  /** "https://firestore.googleapis.com", or the address of an emulator. */
  address: string;
  project: string;
  token: () => Promise<string>;
  request: typeof fetch;
}

const MAX_DOCUMENTS = 100_000;
/** Each part is written completely or not at all. */
const WRITES_AT_ONCE = 400;

/** Says what is wrong with the place, or null. */
export function checkTarget({ database, collection }: Target): string | null {
  if (!/^(\(default\)|[a-z][a-z0-9-]{2,61}[a-z0-9])$/.test(database)) return `"${database}" is not a name of a database.`;
  const parts = collection.split("/");
  const isName = (part: string) => part !== "" && part !== "." && part !== ".." && !/^__.*__$/.test(part);
  if (parts.length % 2 === 0 || !parts.every(isName)) return `"${collection}" is not a name of a collection.`;
  return null;
}

const databasePath = ({ project }: Connection, { database }: Target) => `projects/${project}/databases/${database}`;

async function call(connection: Connection, path: string, body?: object): Promise<unknown> {
  const headers = { Authorization: `Bearer ${await connection.token()}`, "Content-Type": "application/json" };
  const response = await connection.request(`${connection.address}/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers,
    ...(body && { body: JSON.stringify(body) }),
  });
  const answer = (await response.json().catch(() => null)) as { error?: { message?: string; status?: string } } | null;
  if (response.ok) return answer;
  const { status = "", message = `The server answered ${response.status}.` } = answer?.error ?? {};
  if (status === "PERMISSION_DENIED") throw new Error(`The key has no permission to use this database. ${message}`);
  if (body && (status === "FAILED_PRECONDITION" || status === "ALREADY_EXISTS")) {
    throw new Error("A record was changed by somebody else during the writing.");
  }
  throw new Error(message);
}

export async function listDocuments(connection: Connection, target: Target): Promise<StoredDocument[]> {
  const collection = target.collection.split("/").map(encodeURIComponent).join("/");
  const documents: StoredDocument[] = [];
  let page = "";
  do {
    const query = new URLSearchParams({ pageSize: "300", ...(page && { pageToken: page }) });
    const path = `${databasePath(connection, target)}/documents/${collection}?${query}`;
    const answer = (await call(connection, path)) as { documents?: StoredDocument[]; nextPageToken?: string };
    documents.push(...(answer.documents ?? []));
    page = answer.nextPageToken ?? "";
    if (documents.length > MAX_DOCUMENTS) throw new Error(`The collection has more than ${MAX_DOCUMENTS} records.`);
  } while (page);
  return documents;
}

export const documentId = ({ name }: StoredDocument) => name.slice(name.lastIndexOf("/") + 1);

export function toRecord(document: StoredDocument): DatabaseRecord {
  const record: DatabaseRecord = { id: documentId(document), values: {}, other: [] };
  for (const [field, stored] of Object.entries(document.fields ?? {})) {
    if ("nullValue" in stored) record.values[field] = null;
    else if ("stringValue" in stored) record.values[field] = String(stored.stringValue);
    else if ("booleanValue" in stored) record.values[field] = stored.booleanValue === true;
    else if ("integerValue" in stored) record.values[field] = Number(stored.integerValue);
    else if ("doubleValue" in stored) record.values[field] = Number(stored.doubleValue);
    else record.other.push(field);
  }
  return record;
}

function toStored(value: Value): StoredValue {
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  // The same rule as in the libraries of Google: 25 is stored as an integer and 25.5 as a double
  return Number.isSafeInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
}

/** A field called "Unit price" or "ფასი" needs quotes in a mask. */
const fieldPath = (field: string) =>
  /^[A-Za-z_][A-Za-z_0-9]*$/.test(field) ? field : `\`${field.replace(/[\\`]/g, "\\$&")}\``;

const storedFields = (values: Record<string, Value>) =>
  Object.fromEntries(Object.entries(values).map(([field, value]) => [field, toStored(value)]));

/** 20 letters and digits, as Firestore itself names new documents. */
const newId = () => randomBytes(40).toString("base64").replace(/[+/=]/g, "").slice(0, 20);

/** `written` is right also after an error, because the parts before it stay written. */
export async function writeDocuments(
  connection: Connection,
  target: Target,
  { create, update }: Writing,
  current: readonly StoredDocument[],
): Promise<{ written: number; error?: unknown }> {
  const parent = `${databasePath(connection, target)}/documents/${target.collection}`;
  const byId = new Map(current.map((document) => [documentId(document), document]));
  const writes = [
    ...update.map(({ id, values }) => ({
      update: { name: `${parent}/${id}`, fields: storedFields(values) },
      updateMask: { fieldPaths: Object.keys(values).map(fieldPath) },
      // Refused if the record was changed after we read it
      currentDocument: { updateTime: byId.get(id)?.updateTime },
    })),
    ...create.map((values) => ({
      update: { name: `${parent}/${newId()}`, fields: storedFields(values) },
      currentDocument: { exists: false },
    })),
  ];
  let written = 0;
  try {
    while (written < writes.length) {
      const part = writes.slice(written, written + WRITES_AT_ONCE);
      await call(connection, `${databasePath(connection, target)}/documents:commit`, { writes: part });
      written += part.length;
    }
    return { written };
  } catch (error) {
    return { written, error };
  }
}
