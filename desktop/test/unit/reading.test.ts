import { describe, expect, test } from "vitest";
import { columnLetters, toAddress, toPlace } from "../../src/renderer/address";
import { toCleanFile } from "../../src/renderer/clean-file";
import { DEFAULT_FIELDS, learnName, toSheet, type Field } from "../../src/renderer/fields";
import { NO_CORRECTIONS, readFile, type Corrections } from "../../src/renderer/reading";
import { reduce, type Action, type State } from "../../src/renderer/state";

const csv = (...lines: string[]) => new TextEncoder().encode(lines.join("\n"));
const read = (file: Uint8Array, corrections: Partial<Corrections> = {}, fields = DEFAULT_FIELDS) =>
  readFile(file, fields, { ...NO_CORRECTIONS, ...corrections }, {});
const codes = (reading: Awaited<ReturnType<typeof read>>) => reading.result.issues.map((issue) => issue.code);

test("addresses go both ways", () => {
  expect(columnLetters(27)).toBe("AB");
  for (const address of ["A1", "Z9", "AA10", "XFD1048576"]) expect(toAddress(toPlace(address))).toBe(address);
});

describe("corrections", () => {
  const file = csv("Code,Name,Price,Boxes", "LMP-1,Desk lamp,25,4");

  test("a column that was not recognised gets the chosen field", async () => {
    expect((await read(file)).result.rows[0]?.stock).toBeNull();
    const reading = await read(file, { columns: { 3: "stock" } });
    expect(reading.result.rows[0]?.stock).toBe(4);
    expect(reading.fieldOfColumn.get(3)).toBe("stock");
    // The screen still shows the title from the file
    expect(reading.cells[0]?.[3]).toBe("Boxes");
  });

  test("ignoring one of two columns with the same meaning solves the duplicate", async () => {
    const twice = csv("Code,Name,Price,Price", "LMP-1,Desk lamp,25,30");
    const before = await read(twice);
    expect(codes(before)).toEqual(["duplicate_column", "duplicate_column"]);
    expect([...before.fieldOfColumn]).toContainEqual([3, "price"]);
    const after = await read(twice, { columns: { 2: null } });
    expect(after.result.rows[0]?.price).toBe(30);
  });

  test("a header with unknown names is read after the row and the columns are chosen", async () => {
    const unknown = csv("Spring", "Ref,Label,Cost", "LMP-1,Desk lamp,25");
    expect(codes(await read(unknown))).toEqual(["header_not_found"]);
    const row = await read(unknown, { headerRow: 1 });
    expect(row.headerRow).toBe(1);
    const one = await read(unknown, { headerRow: 1, columns: { 0: "code" } });
    expect(one.fieldOfColumn.get(0)).toBe("code");
    const all = await read(unknown, { headerRow: 1, columns: { 0: "code", 1: "name", 2: "price" } });
    expect(all.result.issues).toEqual([]);
    expect(all.result.rows).toEqual([{ code: "LMP-1", name: "Desk lamp", price: 25, stock: null }]);
  });

  test("a column without a title can be chosen, addresses of problems stay the same", async () => {
    const reading = await read(csv("Code,Name,Price,", "LMP-1,Desk lamp,25,many"), { columns: { 3: "stock" } });
    expect(reading.result.issues).toMatchObject([{ cell: "D2", code: "invalid_number", field: "stock" }]);
  });
});

describe("learning names", () => {
  test("a learned title is recognised in the next file", async () => {
    const fields = learnName(DEFAULT_FIELDS, "stock", "Boxes");
    const next = await read(csv("Code,Name,Price,BOXES", "LMP-2,Floor lamp,90,2"), {}, fields);
    expect(next.result.rows[0]?.stock).toBe(2);
  });

  test("a title that already means another field is not learned", () => {
    expect(learnName(DEFAULT_FIELDS, "stock", "Price")).toBe(DEFAULT_FIELDS);
    expect(learnName(DEFAULT_FIELDS, "stock", "  ")).toBe(DEFAULT_FIELDS);
  });

  test("a title moves when it is chosen for another field", () => {
    const first = learnName(DEFAULT_FIELDS, "stock", "Boxes");
    const second = learnName(first, "name", "Boxes");
    expect(second.filter((field) => field.synonyms.includes("Boxes")).map((field) => field.name)).toEqual(["name"]);
  });
});

describe("state", () => {
  const start: State = { fields: DEFAULT_FIELDS, file: null, corrections: NO_CORRECTIONS, options: {} };
  const run = (...actions: Action[]) => actions.reduce(reduce, start);
  const file = (id: number, content = "a"): Action => ({ type: "file", update: { id, name: "a.csv", bytes: csv(content) } });

  test("corrections survive a change of the file and not a new file", () => {
    const choose: Action = { type: "column", column: 3, title: "Boxes", field: "stock", sameField: [] };
    const options: Action = { type: "options", options: { decimalSeparator: "." } };
    const changed = run(file(1), choose, options, file(1, "b"));
    expect(changed.corrections.columns).toEqual({ 3: "stock" });
    expect(changed.file?.changes).toBe(1);
    const other = [file(2)].reduce(reduce, changed);
    expect([other.corrections, other.options]).toEqual([NO_CORRECTIONS, {}]);
  });

  test("a file that disappeared keeps its last content", () => {
    const state = run(file(1), { type: "file", update: { id: 1, name: "a.csv", problem: "missing" } });
    expect(state.file).toMatchObject({ problem: "missing", bytes: csv("a") });
  });

  test("choosing a column releases the one that had the field", () => {
    const state = run(file(1), { type: "column", column: 5, title: "New price", field: "price", sameField: [2] });
    expect(state.corrections.columns).toEqual({ 2: null, 5: "price" });
  });

  test("renaming and removing a field keeps the chosen columns consistent", () => {
    const choose: Action = { type: "column", column: 3, title: "Boxes", field: "stock", sameField: [] };
    expect(run(file(1), choose, { type: "change", index: 3, change: { name: "boxes" } }).corrections.columns).toEqual({ 3: "boxes" });
    expect(run(file(1), choose, { type: "remove", index: 3 }).corrections.columns).toEqual({});
  });

  test("only one field is the key", () => {
    const state = run({ type: "change", index: 1, change: { key: true } });
    expect(state.fields.filter((field) => field.key).map((field) => field.name)).toEqual(["name"]);
  });
});

test("mistakes in the list of fields are explained", () => {
  const [code, name] = DEFAULT_FIELDS as [Field, Field];
  expect(() => toSheet([{ ...code, name: " " }])).toThrow("Every field needs a name");
  expect(() => toSheet([code, { ...name, name: "code" }])).toThrow('Two fields are called "code"');
});

test("a clean file gives back exactly the same rows", async () => {
  const fields: Field[] = [
    ...DEFAULT_FIELDS,
    { name: "size", type: "text", synonyms: [], required: false, key: false },
    { name: "added", type: "date", synonyms: [], required: false, key: false },
    { name: "active", type: "boolean", synonyms: [], required: false, key: false },
  ];
  const rows = [
    { code: "00123", name: "სანათი & <co>", price: 25.5, stock: 4, size: "3-5", added: "2026-03-05", active: true },
    { code: "=1+1", name: "Two\nlines", price: 1200, stock: null, size: null, added: null, active: false },
  ];
  const { result } = await readFile(await toCleanFile(fields, rows), fields, NO_CORRECTIONS, {});
  expect(result.issues).toEqual([]);
  expect(result.rows).toEqual(rows);
});
