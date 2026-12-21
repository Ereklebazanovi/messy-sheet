import { keyField, keyIdentity, type FieldDefinitions, type FieldName, type RowOf, type Sheet } from "./sheet.js";

/** One field that gets a new value. `field` tells which type `from` and `to` have. */
export type FieldChange<Row> = {
  [Name in keyof Row]: { field: Name; from: Row[Name] | null; to: NonNullable<Row[Name]> };
}[keyof Row];

export interface Plan<Row, Existing> {
  /** Rows whose key is not among the existing records. */
  create: Row[];
  /** Existing records that differ from the file, field by field. */
  update: { existing: Existing; row: Row; changes: FieldChange<Row>[] }[];
  /** Existing records that the file does not change. */
  unchanged: Existing[];
  /** Rows whose key belongs to several existing records. Which one to change is not guessed. */
  conflicts: { row: Row; existing: Existing[] }[];
}

/**
 * Compares parsed rows with existing records by the key field and says what would change. Nothing
 * is written. An empty cell never erases a value, and a record that is not in the file is left alone.
 */
export function planChanges<
  Fields extends FieldDefinitions,
  Existing extends { [Name in FieldName<Fields>]?: RowOf<Sheet<Fields>>[Name] | null },
>(
  sheet: Sheet<Fields>,
  rows: readonly RowOf<Sheet<Fields>>[],
  existing: readonly Existing[],
): Plan<RowOf<Sheet<Fields>>, Existing> {
  type Row = RowOf<Sheet<Fields>>;
  const key = keyField(sheet);
  if (key === undefined) throw new Error("planChanges needs a field with key: true");

  const byKey = Map.groupBy(existing, (record) => keyIdentity(record[key]));
  const plan: Plan<Row, Existing> = { create: [], update: [], unchanged: [], conflicts: [] };
  for (const row of rows) {
    const [record, ...others] = byKey.get(keyIdentity(row[key])) ?? [];
    if (record === undefined) {
      plan.create.push(row);
    } else if (others.length > 0) {
      plan.conflicts.push({ row, existing: [record, ...others] });
    } else {
      const changes = (Object.keys(sheet.fields) as FieldName<Fields>[]).flatMap((field) => {
        const from: unknown = record[field] ?? null;
        const to = row[field];
        // The key matched already: "kr-1" in the file does not rename "KR-1"
        if (field === key || to === null || to === from) return [];
        return [{ field, from, to } as FieldChange<Row>];
      });
      if (changes.length > 0) plan.update.push({ existing: record, row, changes });
      else plan.unchanged.push(record);
    }
  }
  return plan;
}
