import { describe, expect, expectTypeOf, test } from "vitest";
import type { Cells } from "../src/index.js";
import { detectHeader } from "../src/header.js";
import { products } from "./products.js";

const codes = (cells: Cells) => detectHeader(cells, products).issues.map((issue) => issue.code);

describe("matching columns", () => {
  test.each([
    ["Georgian", ["ფასი", "რაოდენობა", "კოდი", "სახელი"]],
    ["English", ["Price (₾)", "Qty", "SKU", "Product name"]],
    ["Russian", ["Цена", "Количество", "Артикул", "Наименование"]],
    ["mixed and untidy", ["  PRICE * ", "მარაგი (ცალი)", "product_code", "НАИМЕНОВАНИЕ:"]],
  ])("%s names in any order", (_language, titles) => {
    expect(detectHeader([titles, [10, 3, "LMP-1", "Desk lamp"]], products)).toEqual({
      header: { row: 0, columns: { price: 0, stock: 1, code: 2, name: 3 }, ignored: [] },
      issues: [],
    });
  });

  test("unknown columns are listed, columns without a title are not", () => {
    const { header, issues } = detectHeader([["Code", "Name", null, "Shelf (row)", "Price", 2026]], products);
    expect(issues).toEqual([]);
    expect(header?.columns).toEqual({ code: 0, name: 1, price: 4 });
    expect(header?.ignored).toEqual([
      { cell: "D1", title: "Shelf (row)" },
      { cell: "F1", title: "2026" },
    ]);
  });

  test("a similar name is not guessed", () => {
    const { header } = detectHeader([["Code", "Name", "Price", "Old price"]], products);
    expect(header?.columns).toEqual({ code: 0, name: 1, price: 2 });
    expect(header?.ignored).toEqual([{ cell: "D1", title: "Old price" }]);
  });

  test("column names are typed from the definition", () => {
    const { header } = detectHeader([], products);
    type Columns = NonNullable<typeof header>["columns"];
    expectTypeOf<keyof Columns>().toEqualTypeOf<"code" | "name" | "variant" | "price" | "stock">();
    expectTypeOf<Columns["price"]>().toEqualTypeOf<number | undefined>();
  });
});

describe("finding the row", () => {
  test("a title, empty rows and an empty first column come before the header", () => {
    const { header, issues } = detectHeader(
      [
        [null, "Stock on 05.03.2026"],
        [],
        [null, null],
        [null, "Product", "Product code", "Unit price (₾)", "Total value"],
        [null, "Desk lamp", "LMP-1", 25, 100],
      ],
      products,
    );
    expect(issues).toEqual([]);
    expect(header).toEqual({
      row: 3,
      columns: { name: 1, code: 2, price: 3 },
      ignored: [{ cell: "E4", title: "Total value" }],
    });
  });

  test("the row with the most known columns wins over a filter block above it", () => {
    const { header } = detectHeader(
      [
        ["Product:", "all", "Price:", "retail"],
        ["Code", "Name", "Price", "Qty"],
        ["LMP-1", "Desk lamp", 25, 4],
      ],
      products,
    );
    expect(header?.row).toBe(1);
  });

  test("the first row wins when the header is repeated on every printed page", () => {
    const titles = ["Code", "Name", "Price"];
    expect(detectHeader([titles, ["LMP-1", "Desk lamp", 25], titles], products).header?.row).toBe(0);
  });

  test("one known name is not enough", () => {
    expect(detectHeader([["Price"], ["Desk lamp", 25]], products)).toEqual({
      header: null,
      issues: [
        {
          code: "header_not_found",
          message:
            'No header row in the first 10 non-empty rows. Expected columns: "code", "name", "variant", "price", "stock".',
        },
      ],
    });
  });

  test("only the first 10 rows with content are searched", () => {
    const titles = ["Code", "Name", "Price"];
    const notes = (count: number): Cells => Array.from({ length: count }, () => ["note"]);
    const empty: Cells = Array.from({ length: 30 }, () => []);
    expect(detectHeader([...empty, ...notes(9), titles], products).header?.row).toBe(39);
    expect(codes([...notes(10), titles])).toEqual(["header_not_found"]);
  });

  test("an empty sheet has no header", () => {
    expect(codes([])).toEqual(["header_not_found"]);
    expect(codes([[], [null, ""]])).toEqual(["header_not_found"]);
  });
});

describe("problems in the header", () => {
  test("two columns for one field: both are reported and neither is used", () => {
    const { header, issues } = detectHeader([["Code", "Name", "Price", "Size", "Color"]], products);
    expect(header?.columns).toEqual({ code: 0, name: 1, price: 2 });
    expect(issues).toEqual([
      {
        code: "duplicate_column",
        cell: "D1",
        field: "variant",
        value: "Size",
        message: 'Column "Size" means "variant", and so does "Color" (E1). Keep only one of them.',
      },
      {
        code: "duplicate_column",
        cell: "E1",
        field: "variant",
        value: "Color",
        message: 'Column "Color" means "variant", and so does "Size" (D1). Keep only one of them.',
      },
    ]);
  });

  test("a required field with two columns is a duplicate, not a missing column", () => {
    expect(codes([["Code", "Name", "Price", "ფასი"]])).toEqual(["duplicate_column", "duplicate_column"]);
  });

  test("missing required and key columns", () => {
    expect(detectHeader([["Price list"], ["Size", "Qty", "Price"]], products).issues).toEqual([
      { code: "missing_column", field: "code", message: 'Required column "code" is missing from the header in row 2.' },
      { code: "missing_column", field: "name", message: 'Required column "name" is missing from the header in row 2.' },
    ]);
  });

  test("a missing optional column is not a problem", () => {
    expect(codes([["Code", "Name", "Price"]])).toEqual([]);
  });
});
