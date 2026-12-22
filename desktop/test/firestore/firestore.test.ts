import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { saveBackup } from "../../src/main/backup";
import { checkTarget, listDocuments, toRecord, writeDocuments, type Connection } from "../../src/main/firestore";
import { startEmulator } from "../emulator";

let emulator: Awaited<ReturnType<typeof startEmulator>>;
let connection: Connection;
beforeAll(async () => {
  emulator = await startEmulator();
  connection = emulator.connection;
}, 40_000);
afterAll(() => emulator?.stop());

const place = (collection: string) => ({ database: "(default)", collection });
/** Puts a document there as another program would. */
const put = (document: string, fields: object) =>
  fetch(`${connection.address}/v1/projects/demo-shop/databases/(default)/documents/${document}`, {
    method: "PATCH",
    headers: { Authorization: "Bearer owner" },
    body: JSON.stringify({ fields }),
  });
const records = async (collection: string) => (await listDocuments(connection, place(collection))).map(toRecord);

test("new records are added and read back in several pages", async () => {
  const create = Array.from({ length: 450 }, (_, i) => ({ code: `P-${i}`, price: i + 0.5, stock: i, active: i % 2 === 0 }));
  expect(await writeDocuments(connection, place("many"), { create, update: [] }, [])).toEqual({ written: 450 });
  const found = await records("many");
  expect(new Set(found.map(({ id }) => id)).size).toBe(450);
  expect(found.find(({ values }) => values.code === "P-7")?.values).toEqual({ code: "P-7", price: 7.5, stock: 7, active: false });
}, 30_000);

test("only the changed fields are written", async () => {
  await put("shop/one", {
    code: { stringValue: "LMP-1" }, "Unit price": { doubleValue: 22.5 }, "ფასი": { integerValue: "22" },
    "a`b\\c": { nullValue: null }, photos: { arrayValue: { values: [{ stringValue: "lamp.webp" }] } }, seen: { timestampValue: "2026-03-05T10:00:00Z" },
  });
  const before = await listDocuments(connection, place("shop"));
  expect(before.map(toRecord)).toEqual([
    { id: "one", values: { code: "LMP-1", "Unit price": 22.5, "ფასი": 22, "a`b\\c": null }, other: ["photos", "seen"] },
  ]);
  const values = { "Unit price": 25, "ფასი": 25.5, "a`b\\c": "text" };
  expect(await writeDocuments(connection, place("shop"), { create: [], update: [{ id: "one", values }] }, before)).toEqual({ written: 1 });
  const [after] = await listDocuments(connection, place("shop"));
  expect(after?.fields).toEqual({
    ...before[0]?.fields, "Unit price": { integerValue: "25" }, "ფასი": { doubleValue: 25.5 }, "a`b\\c": { stringValue: "text" },
  });
});

test("a record that somebody changed in between stops the whole part", async () => {
  await put("busy/one", { stock: { integerValue: "5" } });
  await put("busy/two", { stock: { integerValue: "5" } });
  const before = await listDocuments(connection, place("busy"));
  await put("busy/two", { stock: { integerValue: "4" } });
  const update = [{ id: "one", values: { stock: 9 } }, { id: "two", values: { stock: 9 } }];
  const { written, error } = await writeDocuments(connection, place("busy"), { create: [{ stock: 1 }], update }, before);
  expect(written).toBe(0);
  expect(String(error)).toContain("changed by somebody else");
  expect((await records("busy")).map(({ values }) => values.stock)).toEqual([5, 4]);
});

test("a backup holds every document whole and is never replaced", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "messy-sheet-backup-"));
  const documents = await listDocuments(connection, place("shop"));
  const now = new Date("2026-03-05T10:00:00Z");
  const file = await saveBackup(path.join(folder, "backups"), "demo-shop", place("shop"), documents, now);
  expect(path.basename(file)).toBe("demo-shop shop 2026-03-05T10-00-00-000Z.json");
  expect(JSON.parse(await readFile(file, "utf8")).documents).toEqual(documents);
  await expect(saveBackup(path.join(folder, "backups"), "demo-shop", place("shop"), [], now)).rejects.toThrow("EEXIST");
  await rm(folder, { recursive: true });
});

test("collections inside a document work, other places are refused", async () => {
  await put("shops/main/products/one", { code: { stringValue: "A" } });
  expect(await records("shops/main/products")).toMatchObject([{ id: "one" }]);
  expect(await records("nothing-here")).toEqual([]);
  expect(checkTarget(place("shops/main/products"))).toBeNull();
  for (const wrong of ["", "a/b", "../a", "a//b", "__system__"]) expect(checkTarget(place(wrong))).toContain("is not a name");
  expect(checkTarget({ database: "../other", collection: "a" })).toContain("is not a name of a database");
});
