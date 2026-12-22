import { describe, expect, test } from "vitest";
import type { DatabaseRecord } from "../../src/shared/api";
import { compare, rowsByKey, toExisting, toWriting, type Existing } from "../../src/renderer/compare";
import { DEFAULT_FIELDS } from "../../src/renderer/fields";
import { NO_CORRECTIONS, readFile } from "../../src/renderer/reading";

const read = (...lines: string[]) =>
  readFile(new TextEncoder().encode(lines.join("\n")), DEFAULT_FIELDS, NO_CORRECTIONS, {});
const record = (id: string, values: DatabaseRecord["values"], other: string[] = []): DatabaseRecord => ({ id, values, other });
const existing = (...records: DatabaseRecord[]): Existing => ({ records, unclear: new Set() });

const FILE = ["Code,Name,Price,Qty", "LMP-1,Desk lamp,25.50,4", "LMP-2,Floor lamp,90,", "LMP-3,Kids lamp,30,6"];
const LAMP = { code: "LMP-1", name: "Desk lamp", price: 25.5, stock: 4 };

describe("comparing with a database", () => {
  test("new, changed and equal rows", async () => {
    const { rows } = (await read(...FILE)).result;
    const result = compare(DEFAULT_FIELDS, rows, existing(record("a", { ...LAMP, price: 22 }), record("b", { code: "lmp-2", name: "Floor lamp", price: 90, stock: 7 })));
    expect(result.update).toMatchObject([{ id: "a", changes: [{ field: "price", from: 22, to: 25.5 }] }]);
    // The empty stock in the file does not erase the 7
    expect(result.unchanged).toBe(1);
    expect(result.create).toEqual([{ code: "LMP-3", name: "Kids lamp", price: 30, stock: 6 }]);
    expect(toWriting(result, { create: true, update: true })).toEqual({
      update: [{ id: "a", values: { price: 25.5 } }],
      create: [{ code: "LMP-3", name: "Kids lamp", price: 30, stock: 6 }],
    });
    expect(toWriting(result, { create: false, update: true }).create).toEqual([]);
  });

  test("an empty cell of a new row is not sent", async () => {
    const { rows } = (await read(...FILE.slice(0, 1), FILE[2] ?? "")).result;
    expect(toWriting(compare(DEFAULT_FIELDS, rows, existing()), { create: true, update: true }).create).toEqual([
      { code: "LMP-2", name: "Floor lamp", price: 90 },
    ]);
  });

  test("a value of another type is not replaced", async () => {
    const { rows } = (await read(...FILE.slice(0, 2))).result;
    const text = compare(DEFAULT_FIELDS, rows, existing(record("a", { ...LAMP, price: "22" })));
    expect(text).toMatchObject({ update: [], blocked: [{ reason: '"price" is text there and a number in this file.' }] });
    const { stock: _, ...rest } = LAMP;
    const list = compare(DEFAULT_FIELDS, rows, existing(record("a", rest, ["stock"])));
    expect(list).toMatchObject({ update: [], blocked: [{ reason: '"stock" has a type there that a spreadsheet cannot hold.' }] });
  });

  test("two records with one code", async () => {
    const { rows } = (await read(...FILE.slice(0, 2))).result;
    const result = compare(DEFAULT_FIELDS, rows, existing(record("a", LAMP), record("b", LAMP)));
    expect(result).toMatchObject({ create: [], update: [], unchanged: 0, blocked: [{ row: LAMP }] });
  });

  test("a key with another name in the database is a mistake, not a list of new rows", async () => {
    const { rows } = (await read(...FILE)).result;
    expect(() => compare(DEFAULT_FIELDS, rows, existing(record("a", { productCode: "LMP-1" })))).toThrow('has the field "code"');
    const other = compare(DEFAULT_FIELDS, rows, existing(record("a", { code: "LMP-1", name: "Desk lamp", price: 25.5, quantity: 4 })));
    expect(other.unknownFields).toEqual(["stock"]);
  });

  test("without a key there is nothing to compare by", () => {
    const fields = DEFAULT_FIELDS.map((field) => ({ ...field, key: false }));
    expect(() => compare(fields, [], existing())).toThrow("Unique code of a row");
  });
});

describe("comparing with another file", () => {
  test("a row with a problem in the other file is not called new", async () => {
    const other = toExisting(await read("SKU;Product;Price", "LMP-1;Desk lamp;22", 'LMP-2;Floor lamp;"1,200"'), DEFAULT_FIELDS);
    const result = compare(DEFAULT_FIELDS, (await read(...FILE)).result.rows, other);
    expect(result.update.map(({ row }) => row.code)).toEqual(["LMP-1"]);
    expect(result.blocked.map(({ row }) => row.code)).toEqual(["LMP-2"]);
    expect(result.create.map(({ code }) => code)).toEqual(["LMP-3"]);
  });

  test("a file that cannot be understood says why", async () => {
    const unknown = await read("One,Two", "1,2");
    expect(() => toExisting(unknown, DEFAULT_FIELDS)).toThrow("No header row");
    const twice = await read("Code,Name,Price,Price", "LMP-1,Lamp,1,2");
    expect(() => toExisting(twice, DEFAULT_FIELDS)).toThrow();
  });
});

test("a change is shown in the row of the file", async () => {
  const reading = await read("Price list", "", ...FILE);
  expect([...rowsByKey(reading, "code")]).toEqual([["lmp-1", 3], ["lmp-2", 4], ["lmp-3", 5]]);
});
