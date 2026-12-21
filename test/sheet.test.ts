import { describe, expect, test } from "vitest";
import { defineSheet } from "../src/index.js";
import { normalizeHeader } from "../src/sheet.js";

describe("normalizeHeader", () => {
  test.each([
    ["  PRICE * ", "price"],
    ["Price (₾)", "price"],
    ["Price, €", "price"],
    ["Qty.", "qty"],
    ["Unit\nprice:", "unit price"],
    ["unit_price", "unit price"],
    ["Unit\u00a0price", "unit price"],
    ["Учёт", "учет"],
    ["Кол-во", "кол-во"],
  ])("%j becomes %j", (header, expected) => {
    expect(normalizeHeader(header)).toBe(expected);
  });

  test("Georgian capital letters equal the usual ones", () => {
    expect(normalizeHeader("ᲤᲐᲡᲘ")).toBe("ფასი");
  });

  test("a letter typed as two characters equals the single one", () => {
    expect(normalizeHeader("Учёт".normalize("NFD"))).toBe("учет");
    expect(normalizeHeader("Остаток й".normalize("NFD"))).toBe("остаток й");
  });

  test("a percent sign is kept: a discount and a discount % are different columns", () => {
    expect(normalizeHeader("Discount %")).not.toBe(normalizeHeader("Discount"));
  });
});

describe("defineSheet", () => {
  test("the field name counts as a column name, even without synonyms", () => {
    const sheet = defineSheet({ price: { type: "money" } });
    expect([...sheet.headers]).toEqual([["price", "price"]]);
  });

  test("the same name twice in one field is fine", () => {
    expect(() => defineSheet({ price: { type: "money", synonyms: ["Price", "PRICE"] } })).not.toThrow();
  });

  test("one name for two fields throws", () => {
    expect(() =>
      defineSheet({
        price: { type: "money", synonyms: ["Cost"] },
        expense: { type: "money", synonyms: ["cost (USD)"] },
      }),
    ).toThrow('Column name "cost (USD)" means both "price" and "expense"');
  });

  test("a name without text throws, because it would match every empty cell", () => {
    expect(() => defineSheet({ price: { type: "money", synonyms: ["$"] } })).toThrow(
      'Field "price": "$" has no text to compare',
    );
  });

  test("two key fields throw", () => {
    expect(() => defineSheet({ code: { type: "text", key: true }, barcode: { type: "text", key: true } })).toThrow(
      "Only one field can be the key, not code and barcode",
    );
  });

  test("an unknown field type does not compile", () => {
    // @ts-expect-error "number" is not a field type
    defineSheet({ price: { type: "number" } });
  });
});
