import { describe, expect, test } from "vitest";
import type { Cell } from "../src/index.js";
import type { FieldType } from "../src/sheet.js";
import { parseValue, type ParseOptions } from "../src/values.js";

/** The value, or the issue code. */
const read = (cell: Cell, type: FieldType, options?: ParseOptions) => {
  const parsed = parseValue(cell, type, options);
  return "value" in parsed ? parsed.value : parsed.code;
};
const message = (cell: Cell, type: FieldType) => {
  const parsed = parseValue(cell, type);
  return "message" in parsed ? parsed.message : null;
};
const day = (iso: string) => new Date(`${iso}Z`);

describe("text", () => {
  test.each<[Cell, string]>([
    ["  Desk   lamp ", "Desk lamp"],
    ["00123", "00123"],
    [123, "123"],
    [4006381333931, "4006381333931"],
    [0.1 + 0.2, "0.3"],
    [true, "true"],
    ["Oak \r\n  40 x 60 cm", "Oak\n40 x 60 cm"],
  ])("%j is read as %j", (cell, expected) => {
    expect(read(cell, "text")).toBe(expected);
  });

  test("a size that Excel turned into a date is reported", () => {
    expect(message(day("2026-05-03T00:00"), "text")).toBe(
      "Excel stores this cell as the date 2026-05-03. Format the cell as text and type the value again.",
    );
  });
});

describe("money", () => {
  test.each<[Cell, number]>([
    [19.9, 19.9],
    [0, 0],
    [0.1 + 0.2, 0.3],
    [12_345_678_901.23, 12_345_678_901.23],
    ["12,50", 12.5],
    ["12.5", 12.5],
    ["-3.20", -3.2],
    ["25 ₾", 25],
    ["25₾", 25],
    ["$ 25.99", 25.99],
    ["25 GEL", 25],
    ["25 ლარი", 25],
    ["25,50 руб.", 25.5],
    ["1200", 1200],
    ["1234,50", 1234.5],
  ])("%j is %d", (cell, expected) => {
    expect(read(cell, "money")).toBe(expected);
  });

  test.each<[Cell, string]>([
    ["1,200", "ambiguous_number"],
    ["1.200", "ambiguous_number"],
    ["-15,000 ₾", "ambiguous_number"],
    ["1,2000", "too_many_decimals"],
    ["0,125", "too_many_decimals"],
    [10 / 3, "too_many_decimals"],
    ["1 200", "invalid_number"],
    ["1,200.50", "invalid_number"],
    ["25 / 30", "invalid_number"],
    ["from 25", "invalid_number"],
    ["1e3", "invalid_number"],
    ["₾", "invalid_number"],
    [true, "invalid_number"],
    [day("2026-10-05T00:00"), "invalid_number"],
    [Number.NaN, "invalid_number"],
    [Number.POSITIVE_INFINITY, "invalid_number"],
  ])("%j is reported as %s", (cell, code) => {
    expect(read(cell, "money")).toBe(code);
  });

  test("an ambiguous number says what it can mean", () => {
    expect(message("1,200", "money")).toBe(
      '"1,200" can mean 1200 or 1.2. Write it without a thousands separator.',
    );
  });

  test.each<[string, "." | ",", number | string]>([
    ["1,200", ".", 1200],
    ["1,200", ",", "too_many_decimals"],
    ["1.200", ",", 1200],
    ["1,234,567.89", ".", 1_234_567.89],
    ["1.234.567,89", ",", 1_234_567.89],
    ["1 200,50 ₾", ",", 1200.5],
    ["1\u00a0200,50", ",", 1200.5],
    ["-1,200.50", ".", -1200.5],
    ["12,50", ".", "invalid_number"],
    ["1,20,300", ".", "invalid_number"],
    ["1,200 300", ".", "invalid_number"],
  ])("%j with %j as the decimal separator is %j", (text, decimalSeparator, expected) => {
    expect(read(text, "money", { decimalSeparator })).toBe(expected);
  });
});

describe("integer", () => {
  test.each<[Cell, number | string]>([
    [3, 3],
    ["3", 3],
    ["007", 7],
    ["5.0", 5],
    [-2, -2],
    [2.5, "not_whole_number"],
    ["2,5", "not_whole_number"],
    ["1,200", "ambiguous_number"],
    ["3 pcs", "invalid_number"],
    ["12345678901234567890", "number_too_large"],
  ])("%j is %j", (cell, expected) => {
    expect(read(cell, "integer")).toBe(expected);
  });
});

describe("date", () => {
  test.each<[Cell, string]>([
    [day("2026-03-05T00:00"), "2026-03-05"],
    [day("2026-03-05T18:30"), "2026-03-05"],
    ["2026-03-05", "2026-03-05"],
    ["2026-03-05 18:30", "2026-03-05"],
    ["2026-03-05T18:30:00Z", "2026-03-05"],
    ["5.3.2026", "2026-03-05"],
    ["29.02.2028", "2028-02-29"],
    ["25/03/2026", "2026-03-25"],
    ["03/25/2026", "2026-03-25"],
    ["04/04/2026", "2026-04-04"],
  ])("%j is %s", (cell, expected) => {
    expect(read(cell, "date")).toBe(expected);
  });

  test.each<[Cell, string]>([
    ["03/04/2026", "ambiguous_date"],
    ["03-04-2026", "ambiguous_date"],
    ["31.02.2026", "invalid_date"],
    ["29.02.2026", "invalid_date"],
    ["05.03.26", "invalid_date"],
    ["March 2026", "invalid_date"],
    ["13/13/2026", "invalid_date"],
    [46086, "invalid_date"],
    [day("1899-12-31T14:30"), "invalid_date"],
    [new Date(Number.NaN), "invalid_date"],
  ])("%j is reported as %s", (cell, code) => {
    expect(read(cell, "date")).toBe(code);
  });

  test("the order of day and month can be set", () => {
    expect(read("03/04/2026", "date", { dateOrder: "dmy" })).toBe("2026-04-03");
    expect(read("03/04/2026", "date", { dateOrder: "mdy" })).toBe("2026-03-04");
    expect(read("25/03/2026", "date", { dateOrder: "mdy" })).toBe("invalid_date");
  });
});

describe("boolean", () => {
  test.each<[Cell, boolean]>([
    [true, true],
    [false, false],
    [1, true],
    [0, false],
    ["Yes", true],
    ["კი", true],
    ["არა", false],
    ["Нет", false],
    ["ИСТИНА", true],
  ])("%j is %j", (cell, expected) => {
    expect(read(cell, "boolean")).toBe(expected);
  });

  test("anything else is reported", () => {
    expect(read("maybe", "boolean")).toBe("invalid_boolean");
    expect(read(2, "boolean")).toBe("invalid_boolean");
  });
});

test.each<FieldType>(["text", "integer", "money", "date", "boolean"])(
  "a failed formula is reported for %s",
  (type) => {
    expect(read("#N/A", type)).toBe("formula_error");
    expect(read("#DIV/0!", type)).toBe("formula_error");
  },
);
