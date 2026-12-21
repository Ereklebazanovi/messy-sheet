import { cellAddress, cellText, type Cell, type Rows } from "./cells.js";
import type { Issue } from "./issues.js";
import { normalizeHeader, type FieldDefinitions, type FieldName, type Sheet } from "./sheet.js";

const MAX_SCANNED_ROWS = 10;
/** One known name can be a coincidence, for example a title that says "Price". */
const MIN_KNOWN_COLUMNS = 2;

export interface Header<Field extends string = string> {
  /** Zero-based index of the header row in `rows`. */
  row: number;
  /** Zero-based column of each recognised field. A field with two columns is left out. */
  columns: Partial<Record<Field, number>>;
  /** Columns that have a title but match no field. */
  ignored: { cell: string; title: string }[];
}

export interface HeaderResult<Field extends string = string> {
  header: Header<Field> | null;
  issues: Issue[];
}

/** Finds the header row and matches its columns to the fields of the sheet definition. */
export function detectHeader<Fields extends FieldDefinitions>(
  rows: Rows,
  sheet: Sheet<Fields>,
): HeaderResult<FieldName<Fields>> {
  const fields = Object.keys(sheet.fields) as FieldName<Fields>[];
  const row = findHeaderRow(rows, sheet.headers, Math.min(MIN_KNOWN_COLUMNS, fields.length));
  if (row === null) {
    const expected = fields.map((field) => `"${field}"`).join(", ");
    const message = `No header row in the first ${MAX_SCANNED_ROWS} non-empty rows. Expected columns: ${expected}.`;
    return { header: null, issues: [{ code: "header_not_found", message }] };
  }

  const found = new Map<FieldName<Fields>, { column: number; cell: string; title: string }[]>();
  const header: Header<FieldName<Fields>> = { row, columns: {}, ignored: [] };
  const issues: Issue[] = [];

  for (const [column, value] of (rows[row] ?? []).entries()) {
    const title = cellText(value);
    if (!title) continue;
    const cell = cellAddress(row, column);
    const field = sheet.headers.get(normalizeHeader(value));
    if (field === undefined) header.ignored.push({ cell, title });
    else found.set(field, [...(found.get(field) ?? []), { column, cell, title }]);
  }

  for (const field of fields) {
    const matches = found.get(field) ?? [];
    const [first] = matches;
    if (first && matches.length === 1) {
      header.columns[field] = first.column;
    } else if (first) {
      // Choosing one would be a guess, so every one of them is reported
      for (const { cell, title } of matches) {
        const others = matches.filter((match) => match.cell !== cell);
        const list = others.map((other) => `"${other.title}" (${other.cell})`).join(", ");
        const message = `Column "${title}" means "${field}", and so does ${list}. Keep only one of them.`;
        issues.push({ code: "duplicate_column", message, cell, field, value: title });
      }
    } else if (sheet.fields[field]?.required || sheet.fields[field]?.key) {
      const message = `Required column "${field}" is missing from the header in row ${row + 1}.`;
      issues.push({ code: "missing_column", message, field });
    }
  }
  return { header, issues };
}

/** The row that names the most different fields. The first one wins a tie. */
function findHeaderRow(
  rows: Rows,
  headers: ReadonlyMap<string, string>,
  minimum: number,
): number | null {
  let best: number | null = null;
  let bestCount = 0;
  let scanned = 0;
  for (const [index, cells] of rows.entries()) {
    if (isEmptyRow(cells)) continue;
    if (++scanned > MAX_SCANNED_ROWS) break;
    const known = new Set(cells.map((cell) => headers.get(normalizeHeader(cell))));
    known.delete(undefined);
    if (known.size >= minimum && known.size > bestCount) {
      best = index;
      bestCount = known.size;
    }
  }
  return best;
}

const isEmptyRow = (cells: readonly Cell[]) => cells.every((cell) => cellText(cell) === "");
