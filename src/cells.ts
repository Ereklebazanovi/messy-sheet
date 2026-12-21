/** One cell as a file reader returns it. Empty cells are null, undefined or "". */
export type Cell = string | number | boolean | Date | null | undefined;

/** A sheet as plain rows of cells. `cells[0][0]` is A1, so leading empty rows and columns must be kept. */
export type Cells = readonly (readonly Cell[])[];

/** The cell as one line of text without extra spaces. */
export function cellText(cell: Cell): string {
  if (cell === null || cell === undefined) return "";
  // toISOString throws on an invalid date, String never does
  const isValidDate = cell instanceof Date && !Number.isNaN(cell.getTime());
  const text = isValidDate ? cell.toISOString().slice(0, 10) : String(cell);
  return text.replace(/\s+/g, " ").trim();
}

/** Zero-based row and column to the address a user sees: (0, 0) is "A1", (13, 2) is "C14". */
export function cellAddress(row: number, column: number): string {
  let letters = "";
  // Column letters are base 26 without a zero: after Z comes AA
  for (let rest = column + 1; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    letters = String.fromCharCode(65 + ((rest - 1) % 26)) + letters;
  }
  return `${letters}${row + 1}`;
}
