export type IssueCode =
  // The file
  | "unsupported_file"
  | "unreadable_file"
  // The header row
  | "header_not_found"
  | "missing_column"
  | "duplicate_column"
  // The cells
  | "missing_value"
  | "duplicate_key"
  | "formula_error"
  | "date_in_text"
  | "invalid_number"
  | "ambiguous_number"
  | "too_many_decimals"
  | "not_whole_number"
  | "number_too_large"
  | "invalid_date"
  | "ambiguous_date"
  | "invalid_boolean";

/** A problem in the file. `code` is stable, so an app can show its own translated message. */
export interface Issue {
  code: IssueCode;
  /** Plain English explanation. */
  message: string;
  /** Address such as "C14". Absent when the problem is not in one cell. */
  cell?: string;
  /** Field name from the sheet definition. */
  field?: string;
  /** What the cell contains, as text. */
  value?: string;
}
