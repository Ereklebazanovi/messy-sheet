import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import electronPath from "electron";
import { defineSheet, parseSheet } from "messy-sheet";
import { _electron, type ElectronApplication, type Page } from "playwright-core";
import { afterAll, beforeAll, expect, test, vi } from "vitest";

const project = path.join(import.meta.dirname, "../..");
let folder: string;
let app: ElectronApplication;
let page: Page;
const mistakes: string[] = [];

async function start() {
  app = await _electron.launch({
    executablePath: electronPath as unknown as string,
    args: [project, `--user-data-dir=${path.join(folder, "profile")}`],
  });
  page = await app.firstWindow();
  page.on("pageerror", (error) => mistakes.push(String(error)));
  page.on("console", (line) => line.type() === "error" && mistakes.push(line.text()));
}
const open = (file: string) => page.setInputFiles("input[type=file]", file);
const status = () => page.textContent(".title p");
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
/** Answers the native save dialog, which a test cannot click. */
const answerSave = (filePath: string) =>
  app.evaluate(({ dialog }, answer) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: answer });
  }, filePath);

beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "messy-sheet-app-"));
  await start();
}, 60_000);
afterAll(async () => {
  await app?.close();
  await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
});

const MESSY = ["Price list", "", "SKU;Product;Boxes;Price;Shelf", "00123;Desk lamp;4;25,50 ₾;A1", "LMP-2;Floor lamp;2;1,200;A1", "Total;;6;;"];

test("the page has no access to the computer or to the network", async () => {
  expect(await page.evaluate(() => [typeof globalThis.process, "require" in globalThis])).toEqual(["undefined", false]);
  expect(await page.evaluate(() => Object.keys(window.desktop).sort())).toEqual(["follow", "onUpdate", "openOutside", "save"]);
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
}, 30_000);

test("nothing failed in the page on the way", () => {
  expect(mistakes).toEqual([]);
});
