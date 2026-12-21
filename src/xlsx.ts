import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { readSheet } from "read-excel-file/universal-single-thread";
import type { Cell, Cells } from "./cells.js";

/** Reads the first sheet. Empty rows and columns are kept, so the indexes give the cell address. */
export async function readXlsx(bytes: Uint8Array): Promise<Cells> {
  const cells = await readSheet(prepare(bytes), { detailed: true });
  return cells.map((row) => row.map(({ value, format }) => withLeadingZeros(value, format)));
}

/** What read-excel-file does not handle is changed in the file before it is read. */
function prepare(bytes: Uint8Array): Uint8Array {
  const isSheet = (name: string) => /^xl\/worksheets\/[^/]+\.xml$/.test(name);
  const isStyles = (name: string) => name === "xl/styles.xml";
  const files = unzipSync(bytes, { filter: ({ name }) => isSheet(name) || isStyles(name) });
  const changed: Record<string, Uint8Array> = {};
  for (const [name, content] of Object.entries(files)) {
    const xml = strFromU8(content);
    const repaired = isSheet(name) ? keepFormulaErrors(xml) : completeStyles(xml);
    if (repaired !== xml) changed[name] = strToU8(repaired);
  }
  if (Object.keys(changed).length === 0) return bytes;
  return zipSync({ ...unzipSync(bytes), ...changed }, { level: 0 });
}

/**
 * A failed formula (#N/A, #REF!) would be returned as an empty cell, so a lost price would look like
 * no price at all. As text the error stays visible.
 */
const keepFormulaErrors = (xml: string) => xml.replace(/(<(?:\w+:)?c\s[^>]*?\bt=")e(?=")/g, "$1str");

function completeStyles(xml: string): string {
  // A style may leave out its number format, and the reader fails on that. A style that is based on
  // another one (xfId) takes the format from there.
  const complete = xml.replace(/<(?:\w+:)?xf\b(?![^>]*\bnumFmtId=)(?![^>]*\bxfId="[1-9])/g, '$& numFmtId="0"');
  // Numbers below 164 belong to Excel's own formats, and the reader does not look at their text.
  // SheetJS uses them for other formats too, so these get a number of their own.
  const declared = complete.matchAll(/<(?:\w+:)?numFmt\b[^>]*?\bnumFmtId="(\d+)"/g);
  const taken = new Set(Array.from(declared, ([, id]) => Number(id)).filter((id) => id < 164));
  return complete.replace(/(?<=\bnumFmtId=")\d+(?=")/g, (id) => (taken.has(Number(id)) ? String(Number(id) + 10_000) : id));
}

/** A number with the format "00000" is a code: the user sees 00123, but the cell holds 123. */
function withLeadingZeros(value: Cell, format: string | undefined): Cell {
  const isCode = typeof value === "number" && Number.isInteger(value) && value >= 0 && /^00+$/.test(format ?? "");
  return isCode ? String(value).padStart(format?.length ?? 0, "0") : value;
}
