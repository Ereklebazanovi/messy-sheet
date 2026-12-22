import { planChanges, type RowOf, type Sheet } from "messy-sheet";
import type { DatabaseRecord, Value, Writing } from "../shared/api";
import { toPlace } from "./address";
import { toSheet, type Field } from "./fields";
import type { Reading } from "./reading";

export type Row = RowOf<Sheet>;

export interface Change {
  field: string;
  from: Value | null;
  to: Value;
}

/** What the file is compared with: the documents of a collection, or the rows of another file. */
export interface Existing {
  records: DatabaseRecord[];
  /** Keys of rows that have a problem in the other file. Nobody knows if they are new or changed. */
  unclear: ReadonlySet<string>;
}

export interface Comparison {
  key: string;
  create: Row[];
  update: { id: string; row: Row; changes: Change[] }[];
  unchanged: number;
  /** Rows that need a decision of a person, so they are never written. */
  blocked: { row: Row; reason: string }[];
  /** Fields that no existing record has. Usually a field with another name in the database. */
  unknownFields: string[];
}

/** The same rule as in the library: "kr-1" and "KR-1" are one key. */
export const identity = (key: unknown) => String(key ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();

const typeName = (value: Value) => ({ string: "text", number: "a number", boolean: "yes or no" })[typeof value as "string"];

/** Throws with a message for the user when the two sides cannot be compared. */
export function compare(fields: Field[], rows: Row[], { records, unclear }: Existing): Comparison {
  const key = fields.find((field) => field.key)?.name;
  if (key === undefined) throw new Error('Mark one field as "Unique code of a row" to compare.');
  const has = (field: string) => ({ values, other }: DatabaseRecord) => field in values || other.includes(field);
  if (records.length > 0 && !records.some(({ values }) => identity(values[key]) !== "")) {
    throw new Error(`None of the ${records.length} records has the field "${key}". Give the field the name that it has there.`);
  }
  const comparison: Comparison = { key, create: [], update: [], unchanged: 0, blocked: [], unknownFields: [] };
  const clear = rows.filter((row) => {
    const isClear = !unclear.has(identity(row[key]));
    if (!isClear) comparison.blocked.push({ row, reason: "This row has a problem in the other file." });
    return isClear;
  });

  const recordOf = new Map(records.map((record) => [{ ...record.values }, record]));
  const plan = planChanges(toSheet(fields), clear, [...recordOf.keys()]);
  comparison.create = plan.create;
  comparison.unchanged = plan.unchanged.length;
  for (const { row, existing } of plan.conflicts) {
    comparison.blocked.push({ row, reason: `${existing.length} records have this code. Which one to change is not known.` });
  }
  for (const { existing, row, changes } of plan.update) {
    const record = recordOf.get(existing);
    if (!record) continue;
    const reason = changes.map((change) => whyNot(change as Change, record)).find(Boolean);
    if (reason) comparison.blocked.push({ row, reason });
    else comparison.update.push({ id: record.id, row, changes: changes as Change[] });
  }
  if (records.length > 0) {
    const used = fields.filter(({ name }) => clear.some((row) => row[name] !== null));
    comparison.unknownFields = used.map(({ name }) => name).filter((name) => !records.some(has(name)));
  }
  return comparison;
}

/** Another type in the database means that another program expects it, so it is not replaced. */
function whyNot({ field, from, to }: Change, { other }: DatabaseRecord): string | null {
  if (other.includes(field)) return `"${field}" has a type there that a spreadsheet cannot hold.`;
  if (from === null || typeof from === typeof to) return null;
  return `"${field}" is ${typeName(from)} there and ${typeName(to)} in this file.`;
}

/** What is sent to the database. An empty cell is not sent, so it never erases a value. */
export function toWriting({ create, update }: Comparison, use: { create: boolean; update: boolean }): Writing {
  const filled = (row: Row) => Object.fromEntries(Object.entries(row).filter((entry): entry is [string, Value] => entry[1] !== null));
  return {
    create: use.create ? create.map(filled) : [],
    update: use.update
      ? update.map(({ id, changes }) => ({ id, values: Object.fromEntries(changes.map(({ field, to }) => [field, to])) }))
      : [],
  };
}

/** Another file as the existing side of a comparison. Throws with a message for the user. */
export function toExisting({ result, cells }: Reading, fields: Field[]): Existing {
  const blocking = result.issues.find(({ cell, code }) => !cell || code === "duplicate_column");
  if (!result.header || blocking) throw new Error(blocking?.message ?? "The column names were not found.");
  const key = fields.find((field) => field.key)?.name ?? "";
  const column = result.header.columns[key] ?? -1;
  const unclear = result.issues.flatMap(({ cell }) => (cell ? [identity(cells[toPlace(cell).row]?.[column])] : []));
  return {
    records: result.rows.map((values, index) => ({ id: String(index), values, other: [] })),
    unclear: new Set(unclear.filter(Boolean)),
  };
}

/** Where each key is in the file, to show a change in its place. */
export function rowsByKey({ cells, headerRow, fieldOfColumn }: Reading, key: string): Map<string, number> {
  const column = [...fieldOfColumn].find(([, field]) => field === key)?.[0] ?? -1;
  const rows = new Map<string, number>();
  cells.forEach((line, row) => {
    const value = identity(line[column]);
    if (value && row > (headerRow ?? 0) && !rows.has(value)) rows.set(value, row);
  });
  return rows;
}
