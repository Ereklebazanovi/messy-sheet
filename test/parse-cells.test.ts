import { describe, expect, expectTypeOf, test } from "vitest";
import { defineSheet, parseCells, type Cells, type RowOf } from "../src/index.js";
import { products } from "./products.js";

const TITLES = ["Code", "Name", "Size", "Price", "Qty"];
const parse = (...lines: Cells) => parseCells([TITLES, ...lines], products);
const problems = (...lines: Cells) => parse(...lines).issues.map((issue) => `${issue.cell} ${issue.code}`);

describe("rows", () => {
  test("good cells become a typed row, an empty optional cell becomes null", () => {
    const { rows, issues } = parse(["LMP-1", " Desk  lamp", null, "25,50 ₾", "4"]);
    expect(issues).toEqual([]);
    expect(rows).toEqual([{ code: "LMP-1", name: "Desk lamp", variant: null, price: 25.5, stock: 4 }]);
  });

  test("the row type comes from the definition", () => {
    const { rows } = parse();
    type Row = { code: string; name: string; variant: string | null; price: number; stock: number | null };
    expectTypeOf(rows).toEqualTypeOf<Row[]>();
    expectTypeOf<RowOf<typeof products>>().toEqualTypeOf<Row>();

    const visits = defineSheet({ day: { type: "date", required: true }, paid: { type: "boolean" } });
    expectTypeOf<RowOf<typeof visits>>().toEqualTypeOf<{ day: string; paid: boolean | null }>();
  });

  test("an optional column that is not in the file gives null", () => {
    const { rows } = parseCells([["Code", "Name", "Price"], ["LMP-1", "Desk lamp", 25]], products);
    expect(rows).toEqual([{ code: "LMP-1", name: "Desk lamp", variant: null, price: 25, stock: null }]);
  });

  test("a row with a problem is left out, the others stay", () => {
    const { rows, issues } = parse(
      ["LMP-1", "Desk lamp", null, "1,200", 4],
      ["LMP-2", "Floor lamp", null, 90, 2],
    );
    expect(rows.map((row) => row.code)).toEqual(["LMP-2"]);
    expect(issues).toEqual([
      {
        code: "ambiguous_number",
        cell: "D2",
        field: "price",
        value: "1,200",
        message: '"1,200" can mean 1200 or 1.2. Write it without a thousands separator.',
      },
    ]);
  });

  test("every problem of a row is reported at once, from top to bottom", () => {
    expect(
      problems(["LMP-1", null, null, "cheap", 2.5], [], [null, "Floor lamp", null, 90, 2]),
    ).toEqual(["B2 missing_value", "D2 invalid_number", "E2 not_whole_number", "A4 missing_value"]);
  });

  test("nothing is read when the header is unclear", () => {
    const { rows, issues } = parseCells(
      [["Code", "Name", "Price", "Size", "Color"], ["LMP-1", "Desk lamp", 25, "S", "red"]],
      products,
    );
    expect(rows).toEqual([]);
    expect(issues.map((issue) => issue.code)).toEqual(["duplicate_column", "duplicate_column"]);
  });

  test("options reach the values", () => {
    const { rows } = parseCells([TITLES, ["LMP-1", "Desk lamp", null, "1,200", 1]], products, {
      decimalSeparator: ".",
    });
    expect(rows[0]?.price).toBe(1200);
  });
});

describe("keys", () => {
  test("the same key twice: both rows are reported and neither is used", () => {
    const { rows, issues } = parse(
      ["LMP-1", "Desk lamp", null, 25, 4],
      ["LMP-2", "Floor lamp", null, 90, 2],
      ["lmp-1 ", "Desk lamp, white", null, 27, 1],
    );
    expect(rows.map((row) => row.code)).toEqual(["LMP-2"]);
    expect(issues.map(({ cell, code, message }) => ({ cell, code, message }))).toEqual([
      { cell: "A2", code: "duplicate_key", message: '"LMP-1" is also in A4. Each "code" can appear only once.' },
      { cell: "A4", code: "duplicate_key", message: '"lmp-1" is also in A2. Each "code" can appear only once.' },
    ]);
  });

  test("a repeated key is found even if the other row has its own problem", () => {
    expect(problems(["LMP-1", "Desk lamp", null, "cheap", 4], ["LMP-1", "Desk lamp", null, 25, 4])).toEqual([
      "D2 invalid_number",
      "A2 duplicate_key",
      "A3 duplicate_key",
    ]);
  });

  test("empty keys are missing, not repeated", () => {
    expect(problems([null, "Desk lamp", null, 25, 4], [null, "Floor lamp", null, 90, 2])).toEqual([
      "A2 missing_value",
      "A3 missing_value",
    ]);
  });
});

describe("rows that are not records", () => {
  test.each<[string, Cells[number]]>([
    ["under the name", [null, "სულ ჯამში:", null, null, 6]],
    ["under the key", ["Total:", null, null, null, 6]],
    ["in Russian", ["ИТОГО", null, null, 115, 6]],
  ])("a totals row with the label %s is skipped and listed", (_place, totals) => {
    const { rows, issues, totals: skipped } = parse(["LMP-1", "Desk lamp", null, 25, 4], totals);
    expect(issues).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(skipped).toHaveLength(1);
    expect(skipped[0]?.cell).toMatch(/^[AB]3$/);
  });

  test("a product whose name starts with Total is a product", () => {
    const { rows, totals } = parse(
      ["TTL-1", "Total", null, 25, 4],
      ["TOTAL-2", "Total care polish", null, 9, 1],
    );
    expect(rows).toHaveLength(2);
    expect(totals).toEqual([]);
  });

  test("a row without a key is not mistaken for a totals row", () => {
    expect(problems([null, "Total care polish", null, 9, 1])).toEqual(["A2 missing_value"]);
  });

  test("empty rows, notes outside the known columns and a repeated header are skipped", () => {
    const { rows, issues } = parseCells(
      [
        [...TITLES, "Notes"],
        ["LMP-1", "Desk lamp", null, 25, 4],
        [null, "", null, null, null, "checked by the shop"],
        [...TITLES, "Notes"],
        ["LMP-2", "Floor lamp", null, 90, 2],
      ],
      products,
    );
    expect(issues).toEqual([]);
    expect(rows.map((row) => row.code)).toEqual(["LMP-1", "LMP-2"]);
  });
});

test("the original cells are returned for showing the problems in place", () => {
  const cells: Cells = [TITLES, ["LMP-1", "Desk lamp", null, "1,200", 4]];
  expect(parseCells(cells, products).cells).toBe(cells);
});

test("a definition without a key reads repeated rows as they are", () => {
  const visits = defineSheet({ day: { type: "date", required: true }, guests: { type: "integer" } });
  const { rows, issues, totals } = parseCells(
    [["Day", "Guests"], ["05.03.2026", 3], ["05.03.2026", 3], ["Total", 6]],
    visits,
  );
  expect(issues).toEqual([]);
  expect(rows).toEqual([{ day: "2026-03-05", guests: 3 }, { day: "2026-03-05", guests: 3 }]);
  expect(totals).toEqual([{ cell: "A4", title: "Total" }]);
});
