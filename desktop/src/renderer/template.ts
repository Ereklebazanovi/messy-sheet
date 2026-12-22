import { parseSheet } from "messy-sheet";
import { fieldsOfTemplate, toSheet, type Field } from "./fields";

/** The fields that make the saved file look like this template. Throws with a message for the user. */
export async function readTemplate(bytes: Uint8Array, fields: Field[]): Promise<Field[]> {
  const { cells, header, issues } = await parseSheet(bytes, toSheet(fields));
  if (cells.length === 0) throw new Error(issues[0]?.message ?? "The template is empty.");
  const lines = cells.map((row) => row.map((cell) => String(cell ?? "").trim()));
  const titles = lines[header?.row ?? lines.findIndex((row) => row.some(Boolean))] ?? [];
  if (!titles.some(Boolean)) throw new Error("The template is empty.");
  return fieldsOfTemplate(fields, titles.filter(Boolean));
}
