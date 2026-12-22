// Installs the built program as a user would, starts it, opens a file and removes it again.
// Usage: node scripts/check-installer.mjs <installer.exe> <expected version> <folder to install into>
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { chromium } from "playwright-core";

const [installer, version, place] = process.argv.slice(2);
if (!installer || !version || !place) throw new Error("Usage: check-installer.mjs <installer.exe> <version> <folder>");
const folder = path.resolve(place);
const program = path.join(folder, "Messy Sheet.exe");
const PORT = 9333;

async function until(what, check, seconds = 60) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    const result = await Promise.resolve(check()).catch(() => false);
    if (result) return result;
    await wait(250);
  }
  throw new Error(`Waited ${seconds} seconds: ${what}`);
}

// NSIS wants /D last and without quotes, also when the path has spaces
const { status } = spawnSync(path.resolve(installer), ["/S", `/D=${folder}`], { windowsVerbatimArguments: true });
if (status !== 0 || !existsSync(program)) throw new Error(`The installer ended with ${status}`);
console.log("installed");

const profile = `${folder} profile`;
mkdirSync(profile, { recursive: true });
const app = spawn(program, [`--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`], { stdio: "ignore" });
try {
  const browser = await until("the program starts", () => chromium.connectOverCDP(`http://127.0.0.1:${PORT}`));
  const page = await until("the window opens", () => browser.contexts()[0]?.pages()[0]);
  page.setDefaultTimeout(5000);
  const shown = await page.textContent("small");
  if (shown !== `Version ${version}`) throw new Error(`The window shows "${shown}"`);
  const list = path.join(profile, "list.csv");
  writeFileSync(list, "SKU;Product;Price\nA-1;Lamp;25,50");
  // Dropped as the system does it, because the program refuses a file without a real path
  const session = await page.context().newCDPSession(page);
  const data = { items: [], files: [list], dragOperationsMask: 1 };
  for (const type of ["dragEnter", "dragOver", "drop"]) {
    await session.send("Input.dispatchDragEvent", { type, x: 300, y: 300, data });
  }
  await until("the file is read", async () => (await page.textContent(".title p")) === "1 row ready, 0 problems");
  console.log(`started, version ${version}, reads files`);
  await browser.close();
} finally {
  app.kill();
  await until("the program closes", () => app.exitCode !== null || app.signalCode !== null);
}

spawnSync(path.join(folder, "Uninstall Messy Sheet.exe"), ["/S"], { stdio: "ignore" });
await until("the program is removed", () => !existsSync(program));
console.log("removed");
