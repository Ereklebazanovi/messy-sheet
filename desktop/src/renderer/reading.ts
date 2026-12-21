import { parseCells, parseSheet, type Cells, type ParseOptions, type ParseResult } from "messy-sheet";
import { toPlace } from "./address";
import { toSheet, type Field } from "./fields";

/** What the user decided by hand for this file. */
export interface Corrections {
  headerRow: number | null;
  /** Column to field name, or null for a column that must be ignored. */
  columns: Record<number, string | null>;
}

export const NO_CORRECTIONS: Corrections = { headerRow: null, columns: {} };

export interface Reading {
  result: ParseResult;
  /** The cells as they are in the file, without the corrections. */
  cells: Cells;
  headerRow: number | null;
  /** Which field each column means now, also when two columns mean the same one. */
  fieldOfColumn: Map<number, string>;
}

/**
 * The library finds columns by their names, so a correction is a name too: a chosen column gets the
 * name of the field in its header cell, an ignored one gets none. The file itself is not changed.
 */
export function applyCorrections(cells: Cells, headerRow: number | null, corrections: Corrections): Cells {
  const columns = Object.entries(corrections.columns);
  if (headerRow === null || (corrections.headerRow === null && columns.length === 0)) return cells;
  const header = [...(cells[headerRow] ?? [])];
  for (const [column, field] of columns) header[Number(column)] = field;
  return cells.map((row, index) => {
    if (index === headerRow) return Array.from(header);
    // Nothing above a header that was chosen by hand can be the header
    return corrections.headerRow !== null && index < headerRow ? [] : row;
  });
}

export async function readFile(
  bytes: Uint8Array,
  fields: Field[],
  corrections: Corrections,
  options: ParseOptions,
): Promise<Reading> {
  const sheet = toSheet(fields);
  const found = await parseSheet(bytes, sheet, options);
  const headerRow = corrections.headerRow ?? found.header?.row ?? null;
  const cells = applyCorrections(found.cells, headerRow, corrections);
  const result = cells === found.cells ? found : parseCells(cells, sheet, options);

  const fieldOfColumn = new Map<number, string>();
  for (const [field, column] of Object.entries(result.header?.columns ?? {})) {
    if (column !== undefined) fieldOfColumn.set(column, field);
  }
  for (const { code, cell, field } of result.issues) {
    if (code === "duplicate_column" && cell && field) fieldOfColumn.set(toPlace(cell).column, field);
  }
  // Before two columns are chosen the library cannot confirm the header, but the choice must show
  for (const [column, field] of Object.entries(corrections.columns)) {
    if (field !== null) fieldOfColumn.set(Number(column), field);
  }
  return { result, cells: found.cells, headerRow, fieldOfColumn };
}
