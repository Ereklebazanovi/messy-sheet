import { cellAddress, cellText, type Cell, type Cells } from "./cells.js";
import { detectHeader, type Header } from "./header.js";
import type { Issue } from "./issues.js";
import {
  keyField,
  keyIdentity,
  normalizeHeader,
  type FieldDefinitions,
  type FieldName,
  type RowOf,
  type Sheet,
} from "./sheet.js";
import { parseValue, type ParseOptions } from "./values.js";

/** The first cell of a totals row says one of these and nothing else. Compared as column names are. */
const TOTAL_LABELS = new Set([
  ...["total", "totals", "subtotal", "sub total", "grand total", "sum"],
  ...["სულ", "ჯამი", "ჯამში", "სულ ჯამში", "სულ ჯამი"],
  ...["итого", "всего", "итог", "итого всего"],
]);

const isTotalLabel = (cell: Cell) => TOTAL_LABELS.has(normalizeHeader(cell));

export interface ParseResult<Fields extends FieldDefinitions = FieldDefinitions> {
  /** Rows without a single problem. A row with an issue is not here. */
  rows: RowOf<Sheet<Fields>>[];
  /** Every problem, from the top of the file to the bottom. */
  issues: Issue[];
  /** Which column was read as which field, or null if no header row was found. */
  header: Header<FieldName<Fields>> | null;
  /** Totals rows that were skipped, by the cell that has the label. */
  totals: { cell: string; title: string }[];
  /** The file as it was read, for showing the problems in place. `cells[13][2]` is C14. */
  cells: Cells;
}

/** Turns plain cells into typed rows. Use it when the cells do not come from a file. */
export function parseCells<Fields extends FieldDefinitions>(
  cells: Cells,
  sheet: Sheet<Fields>,
  options: ParseOptions = {},
): ParseResult<Fields> {
  const { header, issues } = detectHeader(cells, sheet);
  const result: ParseResult<Fields> = { rows: [], issues, header, totals: [], cells };
  // With an unclear header every row could be read wrongly
  if (!header || issues.length > 0) return result;

  const fields = Object.keys(sheet.fields) as FieldName<Fields>[];
  const key = keyField(sheet);
  const isRequired = (field: FieldName<Fields>) => field === key || sheet.fields[field]?.required === true;
  // A totals row has no key. Without a key field, look at the required ones.
  const required = fields.filter(isRequired);
  const anchors = key ? [key] : required.length > 0 ? required : fields;

  const parsed: { row: number; values: Partial<Record<FieldName<Fields>, unknown>>; issues: Issue[] }[] = [];
  for (let row = header.row + 1; row < cells.length; row++) {
    const line = cells[row] ?? [];
    const cellOf = (field: FieldName<Fields>): Cell => line[header.columns[field] ?? -1];
    const found = fields.filter((field) => cellText(cellOf(field)) !== "");
    if (found.length === 0) continue;
    // Printed files repeat the header on every page
    if (found.every((field) => sheet.headers.get(normalizeHeader(cellOf(field))) === field)) continue;

    const isBlank = (field: FieldName<Fields>) => !found.includes(field) || isTotalLabel(cellOf(field));
    const label = anchors.some(isBlank) ? line.findIndex(isTotalLabel) : -1;
    if (label >= 0) {
      result.totals.push({ cell: cellAddress(row, label), title: cellText(line[label]) });
      continue;
    }

    const entry: (typeof parsed)[number] = { row, values: {}, issues: [] };
    parsed.push(entry);
    for (const field of fields) {
      const column = header.columns[field];
      const definition = sheet.fields[field];
      entry.values[field] = null;
      if (column === undefined || !definition) continue;
      const cell = cellAddress(row, column);
      if (!found.includes(field)) {
        if (isRequired(field)) {
          entry.issues.push({ code: "missing_value", message: `"${field}" is empty.`, cell, field });
        }
        continue;
      }
      const value = parseValue(cellOf(field), definition.type, options);
      if ("value" in value) entry.values[field] = value.value;
      else entry.issues.push({ ...value, cell, field, value: cellText(cellOf(field)) });
    }
  }

  if (key) {
    const column = header.columns[key] ?? 0;
    const groups = Map.groupBy(parsed, ({ values }) => keyIdentity(values[key]));
    for (const [identity, group] of groups) {
      if (identity === null || group.length < 2) continue;
      for (const entry of group) {
        const others = group.filter((other) => other !== entry);
        const list = others.map((other) => cellAddress(other.row, column)).join(", ");
        const value = String(entry.values[key]);
        const message = `"${value}" is also in ${list}. Each "${key}" can appear only once.`;
        entry.issues.push({ code: "duplicate_key", message, cell: cellAddress(entry.row, column), field: key, value });
      }
    }
  }

  for (const entry of parsed) {
    result.issues.push(...entry.issues);
    // Every field was checked against its definition above, which TypeScript cannot follow
    if (entry.issues.length === 0) result.rows.push(entry.values as RowOf<Sheet<Fields>>);
  }
  return result;
}
