import { cellText, type Cell } from "./cells.js";

export type FieldType = "text" | "integer" | "money" | "date" | "boolean";

export interface FieldDefinition {
  type: FieldType;
  /** Other column names that mean this field, in any language. The field's own name always counts. */
  synonyms?: readonly string[];
  /** The file must have this column. */
  required?: boolean;
  /** Identifies a record. A key column is always required. */
  key?: boolean;
}

export type FieldDefinitions = Record<string, FieldDefinition>;

export type FieldName<Fields extends FieldDefinitions> = Extract<keyof Fields, string>;

export interface Sheet<Fields extends FieldDefinitions = FieldDefinitions> {
  readonly fields: Fields;
  /** Normalised column name to field name. */
  readonly headers: ReadonlyMap<string, FieldName<Fields>>;
}

/**
 * Column names are compared in this form. Ignored: letter case, extra spaces, units in round
 * brackets, currency signs, "ё" or "е", and the marks * : . , _
 */
export function normalizeHeader(cell: Cell): string {
  return cellText(cell)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[*:.,_\p{Sc}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Describes the records to read. Throws if a column name could mean two fields: that is a mistake
 * in the code, not in a user's file, so it should fail at startup.
 */
export function defineSheet<const Fields extends FieldDefinitions>(fields: Fields): Sheet<Fields> {
  const headers = new Map<string, FieldName<Fields>>();
  for (const field of Object.keys(fields) as FieldName<Fields>[]) {
    for (const name of [field, ...(fields[field]?.synonyms ?? [])]) {
      const header = normalizeHeader(name);
      // An empty name would match every empty cell
      if (!header) throw new Error(`Field "${field}": "${name}" has no text to compare`);
      const other = headers.get(header);
      if (other !== undefined && other !== field) {
        throw new Error(`Column name "${name}" means both "${other}" and "${field}"`);
      }
      headers.set(header, field);
    }
  }
  return { fields, headers };
}
