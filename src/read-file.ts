import type { Cells } from "./cells.js";
import { parseCsv } from "./csv.js";
import { detectHeader } from "./header.js";
import type { Issue } from "./issues.js";
import type { Sheet } from "./sheet.js";

/** A browser File or Blob, a fetch Response, or bytes such as a Node.js Buffer. */
export type FileSource = ArrayBuffer | ArrayBufferView | { arrayBuffer(): Promise<ArrayBuffer> };

// Exists in browsers and in Node.js, but the compiler knows only the language itself
declare class TextDecoder {
  constructor(encoding: string, options: { fatal: boolean });
  decode(bytes: Uint8Array): string;
}

const DELIMITERS = [",", ";", "\t"];
/** Enough text to see the header row, whatever the size of the file. */
const SAMPLE_LENGTH = 50_000;

/** Reads the first sheet of an .xlsx file, or a CSV file. The content decides, not the file name. */
export async function readFile(file: FileSource, sheet: Sheet): Promise<{ cells: Cells } | { issue: Issue }> {
  const bytes = await toBytes(file);
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) {
    const message = "This is an old .xls file or it has a password. Save it as .xlsx without a password.";
    return { issue: { code: "unsupported_file", message } };
  }
  if (startsWith(bytes, [0x50, 0x4b])) {
    try {
      // Loaded only when needed: a CSV file does not pay for the .xlsx reader
      const { readXlsx } = await import("./xlsx.js");
      return { cells: await readXlsx(bytes) };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const message = `This is not a readable .xlsx file (${reason}). Open it in Excel and save it again as .xlsx.`;
      return { issue: { code: "unreadable_file", message } };
    }
  }
  const text = decodeText(bytes);
  if (text === null) {
    const message = 'This text is not in UTF-8. In Excel, save the file as "CSV UTF-8" or as .xlsx.';
    return { issue: { code: "unreadable_file", message } };
  }
  return { cells: parseCsv(text, detectDelimiter(text, sheet)) };
}

async function toBytes(file: FileSource): Promise<Uint8Array> {
  if (ArrayBuffer.isView(file)) return new Uint8Array(file.buffer, file.byteOffset, file.byteLength);
  return new Uint8Array(file instanceof ArrayBuffer ? file : await file.arrayBuffer());
}

const startsWith = (bytes: Uint8Array, signature: number[]) => signature.every((byte, i) => bytes[i] === byte);

/** Null when the text is in an old encoding: guessing one would silently change the letters. */
function decodeText(bytes: Uint8Array): string | null {
  // "Unicode text" from Excel is UTF-16 and says so in its first two bytes
  const encoding = startsWith(bytes, [0xff, 0xfe]) ? "utf-16le" : startsWith(bytes, [0xfe, 0xff]) ? "utf-16be" : "utf-8";
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    return text.includes("\0") ? null : text;
  } catch {
    return null;
  }
}

/** The delimiter that makes the most column names recognisable. */
function detectDelimiter(text: string, sheet: Sheet): string {
  const sample = text.slice(0, SAMPLE_LENGTH);
  const scores = DELIMITERS.map((delimiter) => {
    const { header, issues } = detectHeader(parseCsv(sample, delimiter), sheet);
    return header ? Object.keys(header.columns).length + issues.filter((issue) => issue.cell).length : 0;
  });
  const best = Math.max(...scores);
  if (best > 0) return DELIMITERS[scores.indexOf(best)] ?? ",";
  // No known column names. The cells still have to be right, so that a person can point at the header
  const regularity = DELIMITERS.map((delimiter) => countRegular(parseCsv(sample, delimiter)));
  return DELIMITERS[regularity.indexOf(Math.max(...regularity))] ?? ",";
}

/** How many rows have the most usual width: a table repeats it, commas inside a text do not. The wider one wins a tie. */
function countRegular(rows: string[][]): number {
  const rowsOfWidth = new Map<number, number>();
  for (const { length } of rows) if (length > 1) rowsOfWidth.set(length, (rowsOfWidth.get(length) ?? 0) + 1);
  return Math.max(0, ...[...rowsOfWidth].map(([width, count]) => count - 1 / width));
}
