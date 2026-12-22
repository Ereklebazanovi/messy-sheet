import path from "node:path";
import electronPath from "electron";
import { _electron, type ElectronApplication, type Page } from "playwright-core";

const PROJECT = path.join(import.meta.dirname, "../..");

/** Starts the built app with its own profile and collects every error of the page. */
export async function launch(profile: string, env: Record<string, string> = {}) {
  const app = await _electron.launch({
    executablePath: electronPath as unknown as string,
    // Without the graphics process: on a busy computer it can outlive the app, and closing then waits for it
    args: [PROJECT, `--user-data-dir=${profile}`, "--disable-gpu", "--disable-software-rasterizer"],
    env: { ...(process.env as Record<string, string>), ...env },
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(4000);
  const mistakes: string[] = [];
  page.on("pageerror", (error) => mistakes.push(String(error)));
  page.on("console", (line) => line.type() === "error" && mistakes.push(line.text()));
  return { app, page, mistakes };
}

/** Answers the native dialogs, which a test cannot click. */
export const answerSave = (app: ElectronApplication, filePath: string) =>
  app.evaluate(({ dialog }, answer) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: answer });
  }, filePath);

export const status = (page: Page) => page.textContent(".title p");
