import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, shell, type IpcMainInvokeEvent } from "electron";
import type { FileUpdate, SaveResult } from "../shared/api";
import { chooseKey, forgetKey, project, readRecords, writeRecords } from "./database";
import { followFile } from "./follow-file";
import { followUpdates, restartToUpdate } from "./updates";

/** Only these can be opened, so "Open in Excel" can never start a program that was dropped by mistake. */
const SPREADSHEETS = [".xlsx", ".xlsm", ".csv", ".tsv", ".txt"];
const PAGE_FOLDER = path.join(import.meta.dirname, "../renderer");
const PAGE = process.env.ELECTRON_RENDERER_URL ?? "app://messy-sheet/index.html";
const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
};
/** The page runs only its own code and cannot send anything anywhere. */
const CONTENT_POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; form-action 'none'; base-uri 'none'";

let window: BrowserWindow | null = null;
let followed: { path: string; stop: () => void } | null = null;
let lastId = 0;

// The page gets its own address instead of file://, which could read every file on the computer
protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true } }]);

async function servePage(request: Request): Promise<Response> {
  const file = path.join(PAGE_FOLDER, path.normalize(decodeURIComponent(new URL(request.url).pathname)));
  const type = CONTENT_TYPES[path.extname(file)];
  if (!file.startsWith(PAGE_FOLDER + path.sep) || !type) return new Response(null, { status: 404 });
  try {
    const headers = { "Content-Type": type, "Content-Security-Policy": CONTENT_POLICY };
    return new Response(new Uint8Array(await readFile(file)), { headers });
  } catch {
    return new Response(null, { status: 404 });
  }
}

/** Requests are accepted only from our own page. */
function handle<Args extends unknown[]>(channel: string, action: (...args: Args) => unknown) {
  ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args) => {
    const sender = event.senderFrame?.url;
    if (!sender || new URL(sender).origin !== new URL(PAGE).origin) throw new Error("Unknown sender");
    return action(...(args as Args));
  });
}

handle("follow", (file: unknown) => {
  if (typeof file !== "string" || !path.isAbsolute(file)) return false;
  if (!SPREADSHEETS.includes(path.extname(file).toLowerCase())) return false;
  followed?.stop();
  const id = ++lastId;
  const stop = followFile(file, (state) => {
    const update: FileUpdate = { id, name: path.basename(file), ...state };
    window?.webContents.send("update", update);
  });
  followed = { path: file, stop };
  return true;
});

handle("open-outside", async () => {
  if (followed) await shell.openPath(followed.path);
});

handle("save", async (suggestedName: unknown, bytes: unknown): Promise<SaveResult> => {
  if (!window || typeof suggestedName !== "string" || !(bytes instanceof Uint8Array)) return null;
  const folder = followed ? path.dirname(followed.path) : app.getPath("documents");
  const { canceled, filePath } = await dialog.showSaveDialog(window, {
    defaultPath: path.join(folder, path.basename(suggestedName)),
    filters: [{ name: "Excel", extensions: ["xlsx"] }],
  });
  if (canceled || !filePath) return null;
  // The original is the only copy of what the client sent, so it is never replaced
  if (followed && path.resolve(filePath).toLowerCase() === path.resolve(followed.path).toLowerCase()) {
    return { problem: "original" };
  }
  try {
    await writeFile(filePath, bytes);
    return { name: path.basename(filePath) };
  } catch {
    // Usually an older copy that is still open in Excel
    return { problem: "failed" };
  }
});

handle("project", project);
handle("choose-key", () => (window ? chooseKey(window) : null));
handle("forget-key", forgetKey);
handle("read-records", readRecords);
handle("write-records", (writing: unknown) => (window ? writeRecords(window, writing) : null));
handle("restart-to-update", restartToUpdate);

function createWindow() {
  window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 860,
    minHeight: 560,
    show: false,
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(import.meta.dirname, "../preload/index.cjs"), sandbox: true },
  });
  window.once("ready-to-show", () => window?.show());
  window.on("closed", () => {
    followed?.stop();
    followed = null;
    window = null;
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  void window.loadURL(PAGE);
}

function createMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : []),
      { role: "editMenu" },
      {
        label: "View",
        submenu: [
          { role: "zoomIn" },
          { role: "zoomOut" },
          { role: "resetZoom" },
          { role: "togglefullscreen" },
          ...(app.isPackaged ? [] : [{ role: "toggleDevTools" as const }]),
        ],
      },
    ]),
  );
}

// Its own settings while developing, so that it can run next to the installed program
if (!app.isPackaged && !app.commandLine.hasSwitch("user-data-dir")) {
  app.setPath("userData", `${app.getPath("userData")} dev`);
}

if (app.requestSingleInstanceLock()) {
  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  app.on("activate", () => {
    if (!window) createWindow();
  });
  void app.whenReady().then(() => {
    protocol.handle("app", servePage);
    // No camera, location or notifications: the app needs none of them
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
    createMenu();
    createWindow();
    followUpdates((version) => window?.webContents.send("update-ready", version));
  });
} else {
  app.quit();
}
