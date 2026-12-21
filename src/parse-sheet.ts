import { parseCells, type ParseResult } from "./parse-cells.js";
import { readFile, type FileSource } from "./read-file.js";
import type { FieldDefinitions, Sheet } from "./sheet.js";
import type { ParseOptions } from "./values.js";

/**
 * Reads the first sheet of an .xlsx file, or a CSV file, into typed rows. A problem in the file
 * is always an issue in the result, never an exception.
 */
export async function parseSheet<Fields extends FieldDefinitions>(
  file: FileSource,
  sheet: Sheet<Fields>,
  options: ParseOptions = {},
): Promise<ParseResult<Fields>> {
  const content = await readFile(file, sheet);
  if ("issue" in content) return { rows: [], issues: [content.issue], header: null, totals: [], cells: [] };
  return parseCells(content.cells, sheet, options);
}
