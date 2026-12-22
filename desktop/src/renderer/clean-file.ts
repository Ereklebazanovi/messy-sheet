import type { ParseResult } from "messy-sheet";
import writeExcelFile, { type Cell } from "write-excel-file/universal-single-thread";
import type { Field } from "./fields";

/** An .xlsx file with one header row and only the rows without a problem. */
export async function toCleanFile(fields: Field[], rows: ParseResult["rows"]): Promise<Uint8Array<ArrayBuffer>> {
  const header = fields.map(({ name, title }): Cell => ({ value: title || name, type: String, format: "@", fontWeight: "bold" }));
  const lines = rows.map((row) => fields.map((field) => toCell(field, row[field.name] ?? null)));
  const columns = fields.map(({ name, title }) => {
    const longest = Math.max((title || name).length, ...rows.slice(0, 500).map((row) => String(row[name] ?? "").length));
    return { width: Math.min(60, longest + 3) };
  });
  const blob = await writeExcelFile([header, ...lines], { columns, stickyRowsCount: 1 }).toBlob();
  return new Uint8Array(await blob.arrayBuffer());
}

function toCell({ type }: Field, value: string | number | boolean | null): Cell {
  if (value === null) return null;
  if (typeof value === "boolean") return { value, type: Boolean };
  if (typeof value === "number") return { value, type: Number, format: type === "money" ? "0.00" : "0" };
  if (type === "date") return { value: new Date(`${value}T00:00:00Z`), type: Date, format: "yyyy-mm-dd" };
  // Marked as text, so Excel cannot turn "3-5" into a date or drop the zeros of "00123"
  return { value, type: String, format: "@" };
}
