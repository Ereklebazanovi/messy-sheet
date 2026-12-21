import { cellText, type Cell } from "./cells.js";
import type { IssueCode } from "./issues.js";
import type { FieldType } from "./sheet.js";

/** How to read text that has two meanings. Without these options it is reported, never guessed. */
export interface ParseOptions {
  /** With "." the text "1,200" is 1200. With "," it is 1.2. */
  decimalSeparator?: "." | ",";
  /** With "dmy" the text "03/04/2026" is 3 April. With "mdy" it is March 4. */
  dateOrder?: "dmy" | "mdy";
}

/** What each field type becomes. A date has no time zone, so it stays text: "2026-03-05". */
export interface FieldValues {
  text: string;
  integer: number;
  money: number;
  date: string;
  boolean: boolean;
}

type Problem = { code: IssueCode; message: string };
export type ParsedValue<Value = FieldValues[FieldType]> = { value: Value } | Problem;

const FORMULA_ERROR = /^#(N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!|SPILL!|CALC!)$/i;
const CURRENCY = String.raw`(?:\p{Sc}|GEL|USD|EUR|GBP|RUB|lari|ლარი|лари|руб\.?)`;
const CURRENCY_AT_EDGE = new RegExp(String.raw`^${CURRENCY}\s*|\s*${CURRENCY}$`, "giu");
// ИСТИНА and ЛОЖЬ are what Excel writes to CSV on a Russian computer
const YES = new Set(["true", "yes", "y", "1", "კი", "да", "истина"]);
const NO = new Set(["false", "no", "n", "0", "არა", "нет", "ложь"]);

/** Reads one non-empty cell as the given type. */
export function parseValue(cell: Cell, type: FieldType, options: ParseOptions = {}): ParsedValue {
  const text = cellText(cell);
  if (FORMULA_ERROR.test(text)) {
    return { code: "formula_error", message: `The formula in this cell failed with ${text}.` };
  }
  switch (type) {
    case "text":
      return parseText(cell);
    case "integer":
      return parseInteger(cell, options);
    case "money":
      return parseMoney(cell, options);
    case "date":
      return parseDate(cell, options);
    case "boolean":
      return parseBoolean(text);
  }
}

function parseText(cell: Cell): ParsedValue<string> {
  // Excel turns a code or a size such as "3-5" into a date, and the original text is gone
  if (cell instanceof Date) {
    return {
      code: "date_in_text",
      message: `Excel stores this cell as the date ${cellText(cell)}. Format the cell as text and type the value again.`,
    };
  }
  if (typeof cell === "number" && !Number.isInteger(cell)) {
    // Excel keeps 15 digits, the rest is noise such as 0.30000000000000004
    return { value: String(Number(cell.toPrecision(15))) };
  }
  // Line breaks are kept: they matter in a description
  const lines = String(cell).split(/\r\n|\r|\n/);
  return { value: lines.map((line) => cellText(line)).join("\n").trim() };
}

function parseInteger(cell: Cell, options: ParseOptions): ParsedValue<number> {
  const number = parseNumber(cell, cellText(cell), options);
  if ("code" in number || Number.isInteger(number.value)) return number;
  return { code: "not_whole_number", message: `"${cellText(cell)}" is not a whole number.` };
}

function parseMoney(cell: Cell, options: ParseOptions): ParsedValue<number> {
  const text = cellText(cell);
  const number = parseNumber(cell, text.replace(CURRENCY_AT_EDGE, ""), options);
  if ("code" in number) return number;
  const value = Number(number.value.toFixed(2));
  // A formula result carries tiny noise, so 0.1 + 0.2 still counts as 0.30
  const isNoise = Math.abs(number.value - value) <= 1e-12 * Math.max(1, Math.abs(value));
  if (isNoise && (number.decimals ?? 0) <= 2) return { value };
  return {
    code: "too_many_decimals",
    message: `"${text}" has more than 2 decimals. Excel may show fewer than the cell holds.`,
  };
}

function parseNumber(
  cell: Cell,
  text: string,
  { decimalSeparator }: ParseOptions,
): { value: number; decimals?: number } | Problem {
  if (typeof cell === "number") return Number.isFinite(cell) ? checkSize(cell) : notNumber(cell);
  if (typeof cell !== "string") return notNumber(cell);

  if (decimalSeparator) {
    const [decimal, thousands] = decimalSeparator === "." ? ["\\.", "[, ]"] : [",", "[. ]"];
    const grouped = String.raw`\d{1,3}(${thousands})\d{3}(?:\2\d{3})*`;
    const match = new RegExp(`^(-?(?:\\d+|${grouped}))(?:${decimal}(\\d+))?$`).exec(text);
    if (!match) return notNumber(cell);
    return checkSize(Number(`${match[1]?.replace(/[., ]/g, "")}.${match[3] ?? 0}`), match[3]?.length);
  }

  const match = /^(-?(\d+))(?:[.,](\d+))?$/.exec(text);
  if (!match) return notNumber(cell);
  const [, whole, digits = "", fraction = ""] = match;
  if (fraction.length === 3 && /^[1-9]\d{0,2}$/.test(digits)) {
    const decimal = Number(`${whole}.${fraction}`);
    return {
      code: "ambiguous_number",
      message: `"${text}" can mean ${whole}${fraction} or ${decimal}. Write it without a thousands separator.`,
    };
  }
  return checkSize(Number(`${whole}.${fraction || 0}`), fraction.length);
}

/** Beyond this size JavaScript and Excel both change the last digits without a warning. */
function checkSize(value: number, decimals?: number): { value: number; decimals?: number } | Problem {
  if (Math.abs(value) <= Number.MAX_SAFE_INTEGER) return decimals === undefined ? { value } : { value, decimals };
  return {
    code: "number_too_large",
    message: "This number is too large to store exactly. If it is a code, read it as text.",
  };
}

function notNumber(cell: Cell): Problem {
  const text = cellText(cell);
  return {
    code: "invalid_number",
    message:
      cell instanceof Date
        ? `Excel stores this cell as the date ${text}, not as a number.`
        : `"${text}" is not a plain number. Use only digits and a decimal separator.`,
  };
}

function parseDate(cell: Cell, { dateOrder }: ParseOptions): ParsedValue<string> {
  const text = cellText(cell);
  const invalid: Problem = {
    code: "invalid_date",
    message: `"${text}" is not a date with a day, a month and a four digit year.`,
  };
  if (cell instanceof Date) {
    // Excel stores a time without a date as a moment in 1899
    return /^\d{4}-/.test(text) && cell.getUTCFullYear() >= 1900 ? { value: text } : invalid;
  }
  if (typeof cell !== "string") return invalid;

  const [date = ""] = text.split(/[T ](?=\d{1,2}:\d{2})/);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(date);
  if (iso) return toDate(iso[1], iso[2], iso[3]) ?? invalid;
  // Dots are used only where the day comes first
  const dots = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(date);
  if (dots) return toDate(dots[3], dots[2], dots[1]) ?? invalid;

  const match = /^(\d{1,2})([/-])(\d{1,2})\2(\d{4})$/.exec(date);
  if (!match) return invalid;
  const [, first, , second, year] = match;
  const dayFirst = dateOrder === "mdy" ? undefined : toDate(year, second, first);
  const monthFirst = dateOrder === "dmy" ? undefined : toDate(year, first, second);
  if (dayFirst && monthFirst && dayFirst.value !== monthFirst.value) {
    return {
      code: "ambiguous_date",
      message: `"${text}" can mean ${dayFirst.value} or ${monthFirst.value}. Write it as year-month-day.`,
    };
  }
  return dayFirst ?? monthFirst ?? invalid;
}

/** Undefined when the calendar has no such day, for example 31 February. */
function toDate(year = "", month = "", day = ""): { value: string } | undefined {
  const value = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  const date = new Date(`${value}T00:00:00Z`);
  const isReal = !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
  return isReal ? { value } : undefined;
}

function parseBoolean(text: string): ParsedValue<boolean> {
  const word = text.toLowerCase();
  if (YES.has(word)) return { value: true };
  if (NO.has(word)) return { value: false };
  return { code: "invalid_boolean", message: `"${text}" is not yes or no.` };
}
