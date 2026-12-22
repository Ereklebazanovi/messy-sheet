import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ElectronApplication, Page } from "playwright-core";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { listDocuments, toRecord, writeDocuments } from "../../src/main/firestore";
import { startEmulator } from "../emulator";
import { madeUpKey } from "../made-up-key";
import { launch, status } from "./launch";

const TARGET = { database: "(default)", collection: "products" };
let folder: string;
let emulator: Awaited<ReturnType<typeof startEmulator>>;
let app: ElectronApplication;
let page: Page;
let mistakes: string[];

const start = async () => {
  ({ app, page, mistakes } = await launch(path.join(folder, "profile"), { FIRESTORE_EMULATOR_HOST: emulator.host }));
  await app.evaluate(({ app }, documents) => app.setPath("documents", documents), path.join(folder, "documents"));
};
const records = async () => (await listDocuments(emulator.connection, TARGET)).map(toRecord);
const summary = () => page.textContent(".result > p");
const message = () => page.textContent("#pane [role=status]");
/** Chooses a file or a button in the native dialogs, which a test cannot click. */
const answerOpen = (file: string) =>
  app.evaluate(({ dialog }, answer) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [answer] });
  }, file);
const answerQuestion = (button: number) =>
  app.evaluate(({ dialog }, response) => {
    dialog.showMessageBox = async (...args: unknown[]) => {
      Object.assign(globalThis, { asked: args.at(-1) });
      return { response, checkboxChecked: false };
    };
  }, button);

beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "messy-sheet-database-"));
  await mkdir(path.join(folder, "documents"));
  emulator = await startEmulator();
  const create = [
    { code: "LMP-1", name: "Desk lamp", price: 22, stock: 4 },
    { code: "LMP-2", name: "Floor lamp", price: 90, stock: 7 },
  ];
  await writeDocuments(emulator.connection, TARGET, { create, update: [] }, []);
  await start();
}, 60_000);
afterAll(async () => {
  await app?.close();
  emulator?.stop();
  await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}, 60_000);

test("the key is kept encrypted and the page never gets it", async () => {
  const list = path.join(folder, "list.csv");
  await writeFile(list, 'SKU;Product;Price;Qty\nLMP-1;Desk lamp;25,50;4\nLMP-2;Floor lamp;90;\nLMP-3;Kids lamp;30;6\nLMP-4;Lamp;"1,200";1');
  await page.setInputFiles("input[type=file]", list);
  await vi.waitFor(async () => expect(await status(page)).toBe("3 rows ready, 1 problem"));
  await page.click("#tab-changes");

  const wrong = path.join(folder, "wrong.json");
  await writeFile(wrong, "{}");
  await answerOpen(wrong);
  await page.click("text=Connect to Firestore");
  await vi.waitFor(async () => expect(await message()).toContain("not a service account key"));

  const { file, key } = madeUpKey();
  const download = path.join(folder, "key.json");
  await writeFile(download, file);
  await answerOpen(download);
  await page.click("text=Connect to Firestore");
  await vi.waitFor(async () => expect(await message()).toContain("The key is encrypted"));
  expect(await page.textContent(".database b")).toBe("demo-shop");

  const kept = await readFile(path.join(folder, "profile", "firestore-key.bin"), "latin1");
  expect(kept).not.toContain("PRIVATE KEY");
  expect(kept).not.toContain(key.client_email);
  expect(await page.evaluate(() => window.desktop.project())).toBe("demo-shop");
}, 20_000);

test("the key works after a restart", async () => {
  await app.close();
  await start();
  await page.setInputFiles("input[type=file]", path.join(folder, "list.csv"));
  await page.click("#tab-changes");
  await vi.waitFor(async () => expect(await page.textContent(".database b")).toBe("demo-shop"));
}, 60_000);

test("changes are shown, and nothing is written without a yes", async () => {
  await page.fill(".database input >> nth=0", "products");
  await page.click("text=Compare with Firestore");
  await vi.waitFor(async () => expect(await summary()).toBe("1 new, 1 changed, 1 the same"), { timeout: 5000 });
  expect(await page.textContent(".changes .changed")).toBe("LMP-1price: 22 → 25.5");
  expect(await page.textContent(".result")).toContain("Left out: 1 row with problems.");

  await answerQuestion(1);
  await page.click(".write .primary");
  await vi.waitFor(async () => expect(await page.isEnabled(".write .primary")).toBe(true));
  expect(await app.evaluate(() => (globalThis as unknown as { asked: { message: string } }).asked.message)).toBe(
    'Write to "products" in the project "demo-shop"?',
  );
  expect(await records()).toHaveLength(2);
  expect(await readdir(path.join(folder, "documents"))).toEqual([]);
});

test("if somebody changed the database meanwhile, the user looks again", async () => {
  const before = await listDocuments(emulator.connection, TARGET);
  const lamp = before.map(toRecord).find(({ values }) => values.code === "LMP-1");
  await writeDocuments(emulator.connection, TARGET, { create: [], update: [{ id: lamp?.id ?? "", values: { stock: 3 } }] }, before);
  await answerQuestion(0);
  await page.click(".write .primary");
  await vi.waitFor(async () => expect(await message()).toContain("nothing was written"));
  expect(await records()).toHaveLength(2);
  await vi.waitFor(async () => expect(await page.textContent(".changes .changed")).toBe("LMP-1price: 22 → 25.5\nstock: 3 → 4"));
});

test("a yes saves a backup and writes only the changes", async () => {
  const before = await listDocuments(emulator.connection, TARGET);
  await page.click(".write .primary");
  await vi.waitFor(async () => expect(await message()).toContain("2 records written"), { timeout: 5000 });
  const after = (await records()).map(({ values }) => values).sort((a, b) => String(a.code).localeCompare(String(b.code)));
  expect(after).toEqual([
    { code: "LMP-1", name: "Desk lamp", price: 25.5, stock: 4 },
    { code: "LMP-2", name: "Floor lamp", price: 90, stock: 7 },
    { code: "LMP-3", name: "Kids lamp", price: 30, stock: 6 },
  ]);
  const backups = path.join(folder, "documents", "Messy Sheet backups");
  const [backup = "", ...others] = await readdir(backups);
  expect(others).toEqual([]);
  expect(await message()).toContain(backup);
  expect(JSON.parse(await readFile(path.join(backups, backup), "utf8")).documents).toEqual(before);
  await vi.waitFor(async () => expect(await summary()).toBe("0 new, 0 changed, 3 the same"));
}, 20_000);

test("without a backup nothing is written", async () => {
  const list = path.join(folder, "list.csv");
  await writeFile(list, "SKU;Product;Price\nLMP-1;Desk lamp;99");
  await vi.waitFor(async () => expect(await summary()).toBe("0 new, 1 changed, 0 the same"), { timeout: 8000 });
  // A file in the place of the folder
  const blocked = path.join(folder, "blocked");
  await writeFile(blocked, "");
  await app.evaluate(({ app }, documents) => app.setPath("documents", documents), blocked);
  await page.click(".write .primary");
  await vi.waitFor(async () => expect(await message()).toContain("0 records written"), { timeout: 5000 });
  expect((await records()).map(({ values }) => values.price)).not.toContain(99);
}, 20_000);

test("a wrong name and a forgotten key", async () => {
  await page.fill(".database input >> nth=0", "a/b");
  await page.click("text=Compare with Firestore");
  await vi.waitFor(async () => expect(await message()).toContain('"a/b" is not a name of a collection.'));
  await page.click("text=Forget the key");
  await vi.waitFor(async () => expect(await page.isVisible("text=Connect to Firestore")).toBe(true));
  expect(await readdir(path.join(folder, "profile"))).not.toContain("firestore-key.bin");
  expect(await page.evaluate(() => window.desktop.readRecords({ database: "(default)", collection: "products" }))).toEqual({
    problem: "Choose a key first.",
  });
  expect(mistakes).toEqual([]);
});
