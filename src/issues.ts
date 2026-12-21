export type IssueCode = "header_not_found" | "missing_column" | "duplicate_column";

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
