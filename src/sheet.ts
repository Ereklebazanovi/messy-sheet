import { cellText, type Cell } from "./cells.js";
import type { FieldValues } from "./values.js";

export type FieldType = keyof FieldValues;

export interface FieldDefinition {
  type: FieldType;
  /** Other column names that mean this field, in any language. The field's own name always counts. */
  synonyms?: readonly string[];
  /** The file must have this column. */
  required?: boolean;
  /** Identifies a record, so it is always required and unique. Only one field can be the key. */
  key?: boolean;
}

export type FieldDefinitions = Record<string, FieldDefinition>;

export type FieldName<Fields extends FieldDefinitions> = Extract<keyof Fields, string>;

export interface Sheet<Fields extends FieldDefinitions = FieldDefinitions> {
  readonly fields: Fields;
  /** Normalised column name to field name. */
  readonly headers: ReadonlyMap<string, FieldName<Fields>>;
}

type Value<Field extends FieldDefinition> = Field extends { key: true } | { required: true }
  ? FieldValues[Field["type"]]
  : FieldValues[Field["type"]] | null;

/** The type of one parsed row: `type Product = RowOf<typeof products>`. An empty optional cell is null. */
export type RowOf<S extends { fields: FieldDefinitions }> = {
  -readonly [Name in FieldName<S["fields"]>]: Value<S["fields"][Name]>;
};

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
  const keys = Object.keys(fields).filter((field) => fields[field]?.key);
  if (keys.length > 1) throw new Error(`Only one field can be the key, not ${keys.join(" and ")}`);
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

/** The name of the key field, if the definition has one. */
export function keyField<Fields extends FieldDefinitions>(sheet: Sheet<Fields>): FieldName<Fields> | undefined {
  return (Object.keys(sheet.fields) as FieldName<Fields>[]).find((field) => sheet.fields[field]?.key);
}

/** Keys are compared in this form: "kr-1" and "KR-1" are the same record. */
export function keyIdentity(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  return String(value).normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
}
