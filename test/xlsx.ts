import { strToU8, zipSync } from "fflate";
import { cellAddress } from "../src/cells.js";

type Input = string | number | boolean | Date | null | { error: string } | { value: number; format: string };

const xml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAIN = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const DOC = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";

/** Excel refuses to open a file without these, although nothing uses them. */
const REQUIRED_STYLES =
  '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs>';

/** Builds a small .xlsx file in memory, so that no real file is needed in the repository. */
export function xlsx(...sheets: Input[][][]): Uint8Array {
  const formats = ["yyyy-mm-dd"];
  const cell = (value: Input, address: string): string => {
    if (value === null) return "";
    if (typeof value === "string") return `<c r="${address}" t="inlineStr"><is><t>${xml(value)}</t></is></c>`;
    if (typeof value === "number") return `<c r="${address}"><v>${value}</v></c>`;
    if (typeof value === "boolean") return `<c r="${address}" t="b"><v>${Number(value)}</v></c>`;
    if (value instanceof Date) return `<c r="${address}" s="1"><v>${value.getTime() / 86_400_000 + 25_569}</v></c>`;
    if ("error" in value) return `<c r="${address}" t="e"><f>${value.error === "#N/A" ? "NA()" : "1/0"}</f><v>${value.error}</v></c>`;
    if (!formats.includes(value.format)) formats.push(value.format);
    return `<c r="${address}" s="${formats.indexOf(value.format) + 1}"><v>${value.value}</v></c>`;
  };
  const files: Record<string, string> = {};
  sheets.forEach((rows, index) => {
    const lines = rows.map((row, r) => {
      const cells = row.map((value, c) => cell(value, cellAddress(r, c))).join("");
      return cells && `<row r="${r + 1}">${cells}</row>`;
    });
    files[`xl/worksheets/sheet${index + 1}.xml`] = `<worksheet ${MAIN}><sheetData>${lines.join("")}</sheetData></worksheet>`;
  });
  const ids = sheets.map((_, index) => index + 1);
  files["xl/workbook.xml"] = `<workbook ${MAIN} xmlns:r="${DOC}"><sheets>${ids
    .map((id) => `<sheet name="Sheet${id}" sheetId="${id}" r:id="rId${id}"/>`)
    .join("")}</sheets></workbook>`;
  files["xl/_rels/workbook.xml.rels"] = `<Relationships xmlns="${PACKAGE}/relationships">${ids
    .map((id) => `<Relationship Id="rId${id}" Type="${DOC}/worksheet" Target="worksheets/sheet${id}.xml"/>`)
    .join("")}<Relationship Id="rId0" Type="${DOC}/styles" Target="styles.xml"/></Relationships>`;
  files["xl/styles.xml"] = `<styleSheet ${MAIN}><numFmts count="${formats.length}">${formats
    .map((format, index) => `<numFmt numFmtId="${164 + index}" formatCode="${xml(format)}"/>`)
    .join("")}</numFmts>${REQUIRED_STYLES}<cellXfs count="${formats.length + 1}"><xf numFmtId="0"/>${formats
    .map((_, index) => `<xf numFmtId="${164 + index}" applyNumberFormat="1"/>`)
    .join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  files["_rels/.rels"] = `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${DOC}/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  files["[Content_Types].xml"] = `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${ids
    .map((id) => `<Override PartName="/xl/worksheets/sheet${id}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
    .join("")}</Types>`;
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, content]) => [name, strToU8(HEAD + content)])));
}
