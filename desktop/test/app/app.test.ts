import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { defineSheet, parseSheet } from "messy-sheet";
import type { ElectronApplication, Page } from "playwright-core";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import * as driver from "./launch";

let folder: string;
let app: ElectronApplication;
let page: Page;
let mistakes: string[] = [];

async function start() {
  const before = mistakes;
  ({ app, page, mistakes } = await driver.launch(path.join(folder, "profile")));
  mistakes.unshift(...before);
}
const open = (file: string) => page.setInputFiles("input[type=file]", file);
const status = () => driver.status(page);
const problems = () => page.locator(".problems b").allTextContents();
/** Drops a file the way the system does it. An event made in the page would not have a real path. */
async function drop(file: string) {
  const session = await page.context().newCDPSession(page);
  const data = { items: [], files: [file], dragOperationsMask: 1 };
  for (const type of ["dragEnter", "dragOver", "drop"] as const) {
    await session.send("Input.dispatchDragEvent", { type, x: 300, y: 300, data });
  }
  await session.detach();
}
const answerSave = (file: string) => driver.answerSave(app, file);

beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "messy-sheet-app-"));
  await start();
}, 60_000);
afterAll(async () => {
  await app?.close();
  await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}, 60_000);

const MESSY = ["Price list", "", "SKU;Product;Boxes;Price;Shelf", "00123;Desk lamp;4;25,50 ₾;A1", "LMP-2;Floor lamp;2;1,200;A1", "Total;;6;;"];

test("the page has no access to the computer or to the network", async () => {
  expect(await page.evaluate(() => [typeof globalThis.process, "require" in globalThis])).toEqual(["undefined", false]);
  expect(await page.evaluate(() => Object.keys(window.desktop).sort())).toEqual([
    "chooseKey", "follow", "forgetKey", "onUpdate", "onUpdateReady", "openOutside", "project",
    "readRecords", "restartToUpdate", "save", "writeRecords",
  ]);
  const request = page.evaluate(() => fetch("https://example.com").then(() => "sent", () => "blocked"));
  expect(await request).toBe("blocked");
  expect(await page.evaluate(() => window.desktop.follow(new File(["a"], "made-up.csv")))).toBe(false);
  // The blocked request is the only error so far
  mistakes.length = 0;
});

test("only spreadsheets are opened", async () => {
  const program = path.join(folder, "setup.exe");
  await writeFile(program, "not a spreadsheet");
  await open(program);
  await vi.waitFor(async () => expect(await page.textContent(".notice")).toContain('"setup.exe" is not a spreadsheet'));
});

test("from a messy file to a clean one", async () => {
  const messy = path.join(folder, "list.csv");
  await writeFile(messy, MESSY.join("\n"));
  await drop(messy);
  await vi.waitFor(async () => expect(await status()).toBe("1 row ready, 1 problem"));
  expect(await problems()).toEqual(["D5"]);

  await page.click(".problems button");
  expect(await page.textContent(".bar")).toContain('"1,200" can mean 1200 or 1.2');
  expect(await page.getAttribute(".row .selected", "id")).toBe("cell-D5");

  // The column "Boxes" was not recognised: the user says what it is
  await page.selectOption("[aria-label='Column C, Boxes is read as']", "stock");
  await page.click("#cell-C4");
  await vi.waitFor(async () => expect(await page.textContent(".bar")).toContain('Read as "stock"'));

  const part = path.join(folder, "part.xlsx");
  await answerSave(part);
  await page.click("header .primary");
  await vi.waitFor(async () =>
    expect(await page.textContent(".notice")).toBe('1 row saved to "part.xlsx". Left out: 1 row with problems.'),
  );

  // The user fixes the price in Excel and saves: the app notices it without a click
  await writeFile(messy, MESSY.join("\n").replace("1,200", "1200"));
  await vi.waitFor(async () => expect(await status()).toBe("2 rows ready, 0 problems"), { timeout: 8000 });

  const original = await readFile(messy);
  await answerSave(messy);
  await page.click("header .primary");
  await vi.waitFor(async () => expect(await page.textContent(".notice")).toContain("never replaced"));
  expect(await readFile(messy)).toEqual(original);

  const clean = path.join(folder, "clean.xlsx");
  await answerSave(clean);
  await page.click("header .primary");
  await vi.waitFor(async () => expect(await page.textContent(".notice")).toBe('2 rows saved to "clean.xlsx".'));
  const sheet = defineSheet({ code: { type: "text" }, name: { type: "text" }, price: { type: "money" }, stock: { type: "integer" } });
  expect((await parseSheet(await readFile(clean), sheet)).rows).toEqual([
    { code: "00123", name: "Desk lamp", price: 25.5, stock: 4 },
    { code: "LMP-2", name: "Floor lamp", price: 1200, stock: 2 },
  ]);
}, 30_000);

test("a value with two meanings can be answered once for the whole file", async () => {
  const prices = path.join(folder, "prices.csv");
  await writeFile(prices, "SKU;Product;Price\nA-1;Lamp;1,200\nA-2;Shelf;2,500");
  await open(prices);
  await vi.waitFor(async () => expect(await status()).toBe("0 rows ready, 2 problems"));
  await page.selectOption(".question select", ".");
  await vi.waitFor(async () => expect(await status()).toBe("2 rows ready, 0 problems"));
});

test("a header that was not found is chosen by hand", async () => {
  const unknown = path.join(folder, "unknown.csv");
  await writeFile(unknown, "Ref;Label;Cost\nA-1;Lamp;12.50");
  await open(unknown);
  await vi.waitFor(async () => expect(await page.textContent(".bar")).toContain("No header row"));
  await page.click("#cell-A1");
  await page.click("text=Take column names from row 1");
  for (const [column, field] of [["A, Ref", "code"], ["B, Label", "name"], ["C, Cost", "price"]] as const) {
    await page.selectOption(`[aria-label='Column ${column} is read as']`, field);
  }
  await vi.waitFor(async () => expect(await status()).toBe("1 row ready, 0 problems"));
});

test("changes against an older file are shown in place", async () => {
  const now = path.join(folder, "now.csv");
  const old = path.join(folder, "old.csv");
  await writeFile(now, "SKU;Product;Price\nA-1;Lamp;25.50\nA-2;Shelf;9\nA-3;Mirror;40");
  await writeFile(old, "Price;SKU;Product\n22;A-1;Lamp\n9;a-2;Shelf");
  await open(now);
  await vi.waitFor(async () => expect(await status()).toBe("3 rows ready, 0 problems"));
  await page.click("#tab-changes");
  await page.setInputFiles("#compare-file", old);
  await vi.waitFor(async () => expect(await page.textContent(".result > p")).toBe("1 new, 1 changed, 1 the same"));
  await page.click(".changes .changed button");
  expect(await page.getAttribute(".row .selected", "id")).toBe("cell-A2");
  await page.click(".row .changed");
  expect(await page.textContent(".bar")).toContain('It is "22" there now.');
  expect(await page.locator(".write").count()).toBe(0);
});

test("the saved file takes the shape of a template", async () => {
  const template = path.join(folder, "template.csv");
  await writeFile(template, "კოდი,დასახელება,კატეგორია,ფასი,რაოდენობა\nSAMPLE-1,ნიმუში,ნიმუშები,25,3");
  await page.click("#tab-columns");
  await page.setInputFiles("#template-file", template);
  await vi.waitFor(async () => expect(await page.textContent(".notice")).toContain("5 columns"));
  const shaped = path.join(folder, "shaped.xlsx");
  await answerSave(shaped);
  await page.click("header .primary");
  await vi.waitFor(async () => expect(await page.textContent(".notice")).toContain("3 rows saved"));
  const { cells } = await parseSheet(await readFile(shaped), defineSheet({ code: { type: "text", synonyms: ["კოდი"] }, price: { type: "money", synonyms: ["ფასი"] } }));
  expect(cells.slice(0, 2)).toEqual([["კოდი", "დასახელება", "კატეგორია", "ფასი", "რაოდენობა"], ["A-1", "Lamp", null, 25.5, null]]);
  await page.click("#tab-problems");
});

test("a file with 50,000 rows keeps only the visible ones in the page", async () => {
  const large = path.join(folder, "large.csv");
  const lines = Array.from({ length: 50_000 }, (_, i) => `P-${i};Lamp ${i};${i === 49_999 ? "cheap" : "12,50"}`);
  await writeFile(large, ["SKU;Product;Price", ...lines].join("\n"));
  await open(large);
  await vi.waitFor(async () => expect(await status()).toBe("49999 rows ready, 1 problem"), { timeout: 15_000 });
  expect(await page.locator(".row").count()).toBeLessThan(80);
  await page.click(".problems button");
  await vi.waitFor(async () => expect(await page.textContent("#cell-C50001")).toBe("cheap"));
}, 30_000);

test("chosen names are remembered after a restart", async () => {
  await app.close();
  await start();
  const next = path.join(folder, "next.csv");
  await writeFile(next, "Ref;Label;Cost;Boxes\nA-9;Mirror;40;3");
  await open(next);
  await vi.waitFor(async () => expect(await status()).toBe("1 row ready, 0 problems"));
  expect(await page.inputValue("[aria-label='Column D, Boxes is read as']")).toBe("stock");
}, 60_000);

test("nothing failed in the page on the way", () => {
  expect(mistakes).toEqual([]);
});
