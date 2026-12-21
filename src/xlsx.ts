import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { readSheet } from "read-excel-file/universal-single-thread";
import type { Cell, Cells } from "./cells.js";

/** Reads the first sheet. Empty rows and columns are kept, so the indexes give the cell address. */
export async function readXlsx(bytes: Uint8Array): Promise<Cells> {
  const cells = await readSheet(keepFormulaErrors(bytes), { detailed: true });
  return cells.map((row) => row.map(({ value, format }) => withLeadingZeros(value, format)));
}

/**
 * read-excel-file returns a failed formula (#N/A, #REF!) as an empty cell, so a lost price would
 * look like no price at all. Marking these cells as text in the file keeps the error visible.
 */
function keepFormulaErrors(bytes: Uint8Array): Uint8Array {
  const isSheet = (name: string) => /^xl\/worksheets\/[^/]+\.xml$/.test(name);
  const errorType = /(<(?:\w+:)?c\s[^>]*?\bt=")e(?=")/g;
  const sheets = Object.entries(unzipSync(bytes, { filter: ({ name }) => isSheet(name) }));
  const fixed = sheets
    .map(([name, content]) => [name, strFromU8(content)] as const)
    .filter(([, xml]) => xml.search(errorType) >= 0)
    .map(([name, xml]) => [name, strToU8(xml.replace(errorType, "$1str"))] as const);
  if (fixed.length === 0) return bytes;
  return zipSync({ ...unzipSync(bytes), ...Object.fromEntries(fixed) }, { level: 0 });
}

/** A number with the format "00000" is a code: the user sees 00123, but the cell holds 123. */
function withLeadingZeros(value: Cell, format: string | undefined): Cell {
  const isCode = typeof value === "number" && Number.isInteger(value) && value >= 0 && /^00+$/.test(format ?? "");
  return isCode ? String(value).padStart(format?.length ?? 0, "0") : value;
}
