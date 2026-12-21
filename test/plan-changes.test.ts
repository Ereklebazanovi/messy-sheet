import { describe, expect, expectTypeOf, test } from "vitest";
import { defineSheet, planChanges, type RowOf } from "../src/index.js";
import { products } from "./products.js";

type Product = RowOf<typeof products>;
const row = (code: string, values: Partial<Product> = {}): Product => ({
  code,
  name: "Desk lamp",
  variant: null,
  price: 25,
  stock: null,
  ...values,
});
/** Records as they might come from a database, with fields that the file knows nothing about. */
const existing = [
  { id: 1, code: "LMP-1", name: "Desk lamp", price: 25, stock: 4, photo: "lamp.jpg" },
  { id: 2, code: "LMP-2", name: "Floor lamp", price: 90, stock: 2, photo: null },
];

describe("planChanges", () => {
  test("a new key is created", () => {
    const added = row("LMP-9");
    expect(planChanges(products, [added], existing)).toEqual({
      create: [added],
      update: [],
      unchanged: [],
      conflicts: [],
    });
  });

  test("an update lists only the fields that differ, with the old and the new value", () => {
    const changed = row("LMP-1", { price: 27.5, stock: 0, variant: "S" });
    const plan = planChanges(products, [changed], existing);
    expect(plan.update).toEqual([
      {
        existing: existing[0],
        row: changed,
        changes: [
          { field: "variant", from: null, to: "S" },
          { field: "price", from: 25, to: 27.5 },
          { field: "stock", from: 4, to: 0 },
        ],
      },
    ]);
  });

  test("an empty cell does not erase the existing value", () => {
    const plan = planChanges(products, [row("LMP-1", { stock: null })], existing);
    expect(plan.unchanged).toEqual([existing[0]]);
    expect(plan.update).toEqual([]);
  });

  test("letter case of the key does not matter and does not rename the record", () => {
    const plan = planChanges(products, [row("lmp-1")], existing);
    expect(plan.unchanged).toEqual([existing[0]]);
    expect(plan.create).toEqual([]);
  });

  test("a record that is not in the file is not mentioned", () => {
    const plan = planChanges(products, [row("LMP-1")], existing);
    expect(JSON.stringify(plan)).not.toContain("LMP-2");
  });

  test("two existing records with the same key are a conflict, neither is changed", () => {
    const twins = [{ code: "LMP-1", price: 25 }, { code: "lmp-1", price: 30 }];
    const plan = planChanges(products, [row("LMP-1", { price: 28 })], twins);
    expect(plan).toEqual({
      create: [],
      update: [],
      unchanged: [],
      conflicts: [{ row: row("LMP-1", { price: 28 }), existing: twins }],
    });
  });

  test("applying the plan and planning again finds nothing to do", () => {
    const rows = [row("LMP-1", { price: 30 }), row("LMP-7", { stock: 1 })];
    const plan = planChanges(products, rows, existing);
    const after = [
      ...plan.create,
      ...plan.update.map(({ existing: record, changes }) => ({
        ...record,
        ...Object.fromEntries(changes.map(({ field, to }) => [field, to])),
      })),
    ];
    const again = planChanges(products, rows, after);
    expect([again.create, again.update, again.conflicts]).toEqual([[], [], []]);
    expect(again.unchanged).toHaveLength(2);
  });

  test("a definition without a key throws", () => {
    const visits = defineSheet({ day: { type: "date" } });
    expect(() => planChanges(visits, [], [])).toThrow("planChanges needs a field with key: true");
  });
});

test("types follow the definition", () => {
  const plan = planChanges(products, [], existing);
  expectTypeOf(plan.create).toEqualTypeOf<Product[]>();
  // Existing records keep their own type, with the fields that are not in the definition
  expectTypeOf(plan.unchanged).toEqualTypeOf<typeof existing>();

  const change = plan.update[0]?.changes[0];
  if (change?.field === "price") expectTypeOf(change.to).toEqualTypeOf<number>();
  if (change?.field === "variant") expectTypeOf(change.to).toEqualTypeOf<string>();

  // @ts-expect-error a price is a number in the definition
  planChanges(products, [], [{ code: "LMP-1", price: "25" }]);
});
