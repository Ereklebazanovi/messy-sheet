import { describe, expect, test } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { defineSheet, parseSheet } from "../src/index.js";
import { products } from "./products.js";
import { xlsx } from "./xlsx.js";

const TITLES = ["Code", "Name", "Price", "Qty"];
const LAMP = { code: "LMP-1", name: "Desk lamp", variant: null, price: 25.5, stock: 4 };
const bytes = (text: string) => new TextEncoder().encode(text);
const codes = async (file: Uint8Array) => (await parseSheet(file, products)).issues.map((issue) => issue.code);

describe("xlsx", () => {
  test("empty rows and columns before the table keep the cell addresses right", async () => {
    const file = xlsx([
      [null, "Price list"],
      [],
      [null, ...TITLES],
      [null, "LMP-1", "Desk lamp", 25.5, 4],
      [null, "LMP-2", "Floor lamp", "1,200", 2],
    ]);
    const { rows, issues, header } = await parseSheet(file, products);
    expect(header?.row).toBe(2);
    expect(rows).toEqual([LAMP]);
    expect(issues).toMatchObject([{ cell: "D5", code: "ambiguous_number" }]);
  });

  test("a failed formula is reported, not read as an empty cell", async () => {
    const { rows, issues } = await parseSheet(
      xlsx([TITLES, ["LMP-1", "Desk lamp", 25.5, 4], ["LMP-2", "Floor lamp", 90, { error: "#N/A" }]]),
      products,
    );
    expect(rows).toEqual([LAMP]);
    expect(issues).toEqual([
      {
        code: "formula_error",
        cell: "D3",
        field: "stock",
        value: "#N/A",
        message: "The formula in this cell failed with #N/A.",
      },
    ]);
  });

  test("dates, yes/no cells and codes shown with leading zeros", async () => {
    const orders = defineSheet({
      number: { type: "text", key: true },
      day: { type: "date" },
      paid: { type: "boolean" },
    });
    const { rows, issues } = await parseSheet(
      xlsx([
        ["Number", "Day", "Paid"],
        [{ value: 123, format: "00000" }, new Date("2026-03-05T00:00Z"), true],
        ["00124", new Date("2026-03-05T23:59Z"), false],
      ]),
      orders,
    );
    expect(issues).toEqual([]);
    expect(rows).toEqual([
      { number: "00123", day: "2026-03-05", paid: true },
      { number: "00124", day: "2026-03-05", paid: false },
    ]);
  });

  /** Rebuilds a file the way another program would write it. */
  const rewrite = (file: Uint8Array, ...changes: [name: string, from: string, to: string][]) => {
    const files = unzipSync(file);
    for (const [name, from, to] of changes) {
      const before = strFromU8(files[name] ?? new Uint8Array());
      expect(before).toContain(from);
      files[name] = strToU8(before.replaceAll(from, to));
    }
    return zipSync(files);
  };

  test("a style without a number format does not make the file unreadable", async () => {
    const file = rewrite(
      xlsx([TITLES, [{ value: 123, format: "00000" }, "Desk lamp", 25.5, 4]]),
      ["xl/styles.xml", '<xf numFmtId="0"/>', '<xf fontId="0"/>'],
      ["xl/worksheets/sheet1.xml", '<c r="A1"', '<c r="A1" s="0"'],
    );
    const { rows, issues } = await parseSheet(file, products);
    expect(issues).toEqual([]);
    expect(rows).toEqual([{ ...LAMP, code: "00123" }]);
  });

  test("a format with a number that belongs to Excel is still read, as SheetJS writes it", async () => {
    // 57 is a date in Chinese Excel, 60 is not used
    const file = rewrite(
      xlsx([TITLES, [{ value: 123, format: "00000" }, "Desk lamp", { value: 25.5, format: "0.00 ₾" }, 4]]),
      ["xl/styles.xml", 'numFmtId="165"', 'numFmtId="60"'],
      ["xl/styles.xml", 'numFmtId="166"', 'numFmtId="57"'],
    );
    const { rows, issues } = await parseSheet(file, products);
    expect(issues).toEqual([]);
    expect(rows).toEqual([{ ...LAMP, code: "00123" }]);
  });

  test("only the first sheet is read", async () => {
    const { rows } = await parseSheet(xlsx([TITLES, ["LMP-1", "Desk lamp", 25.5, 4]], [["Notes"]]), products);
    expect(rows).toEqual([LAMP]);
  });

  test("text that looks like XML is not touched", async () => {
    const name = '<c r="A1" t="e"> & co';
    const { rows } = await parseSheet(xlsx([TITLES, ["LMP-1", name, 25.5, { error: "#REF!" }], ["LMP-2", name, 1, 1]]), products);
    expect(rows.map((row) => row.name)).toEqual([name]);
  });
});

describe("csv", () => {
  test.each([
    ["comma", 'Code,Name,Price,Qty\nLMP-1,Desk lamp,"25,50",4\n'],
    ["semicolon, with commas in the text", "Code;Name;Price;Qty;Notes\r\nLMP-1;Desk lamp;25,50;4;big, tall, white, new, sale\r\n"],
    ["tab", "Code\tName\tPrice\tQty\nLMP-1\tDesk lamp\t25.50\t4"],
    ["a title above the table", "Price list, spring, 2026, retail\n\nCode;Name;Price;Qty\nLMP-1;Desk lamp;25,50;4"],
  ])("the delimiter is found: %s", async (_name, text) => {
    const { rows, issues } = await parseSheet(bytes(text), products);
    expect(issues).toEqual([]);
    expect(rows).toEqual([LAMP]);
  });

  test.each([
    ["semicolon, with decimal commas", "Ref;Label;Cost\nA-1;Lamp;12,50\nA-2;Shelf;9,90"],
    ["semicolon, with commas in the text", "Ref;Label\nA-1;big, tall, white, new, sale\nA-2;Shelf\nA-3;Lamp"],
    ["tab", "Ref\tLabel\tCost\nA-1\tLamp, white\t12,50"],
    ["comma", "Ref,Label,Cost\nA-1,Lamp; white,12.50"],
  ])("cells are split right when no column name is known: %s", async (_name, text) => {
    const { cells, issues } = await parseSheet(bytes(text), products);
    expect(issues.map((issue) => issue.code)).toEqual(["header_not_found"]);
    expect(cells[0]?.slice(0, 2)).toEqual(["Ref", "Label"]);
    expect(new Set(cells.map((row) => row.length)).size).toBe(1);
  });

  const georgian = "კოდი,დასახელება,ფასი\n00123,სანათი,12.50";
  test.each([
    ["without a byte order mark, as Google Sheets writes it", bytes(georgian)],
    ["with a byte order mark, as Excel writes it", bytes(`\uFEFF${georgian}`)],
    ["in UTF-16, as Excel writes Unicode text", new Uint8Array(Buffer.from(`\uFEFF${georgian}`, "utf16le"))],
  ])("Georgian text %s", async (_name, file) => {
    const { rows } = await parseSheet(file, products);
    expect(rows).toEqual([{ code: "00123", name: "სანათი", variant: null, price: 12.5, stock: null }]);
  });
});

describe("files that cannot be read", () => {
  test("an old .xls file or one with a password", async () => {
    expect(await codes(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1]))).toEqual(["unsupported_file"]);
  });

  test("a damaged .xlsx file and another kind of zip file", async () => {
    const good = xlsx([TITLES]);
    expect(await codes(good.slice(0, good.length / 2))).toEqual(["unreadable_file"]);
    expect(await codes(zipSync({ "word/document.xml": strToU8("<document/>") }))).toEqual(["unreadable_file"]);
  });

  test("text in an old encoding is not guessed", async () => {
    const windows1251 = new Uint8Array([0xca, 0xee, 0xe4, 0x3b, 0xd6, 0xe5, 0xed, 0xe0]);
    expect(await codes(windows1251)).toEqual(["unreadable_file"]);
  });

  test("an empty file", async () => {
    expect(await codes(new Uint8Array())).toEqual(["header_not_found"]);
  });
});

test("every kind of input gives the same result", async () => {
  const file = xlsx([TITLES, ["LMP-1", "Desk lamp", 25.5, 4]]);
  const copy = file.slice().buffer;
  for (const source of [file, Buffer.from(file), copy, new Blob([copy]), new Response(copy)]) {
    expect((await parseSheet(source, products)).rows).toEqual([LAMP]);
  }
});
