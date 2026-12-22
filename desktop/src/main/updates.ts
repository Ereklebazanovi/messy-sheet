import { app } from "electron";
import electronUpdater from "electron-updater";

const SIX_HOURS = 6 * 60 * 60 * 1000;

/** Downloads a new release in the background. It is installed when the user agrees or closes the app. */
export function followUpdates(onReady: (version: string) => void): void {
  if (!app.isPackaged) return;
  const { autoUpdater } = electronUpdater;
  // Whole installers only: a patch would need the blockmap of the old release, which is not kept
  autoUpdater.disableDifferentialDownload = true;
  autoUpdater.on("update-downloaded", ({ version }) => onReady(version));
  // Without internet there is no update now. The next check comes by itself.
  autoUpdater.on("error", (error) => console.warn("Update:", error.message));
  const check = () => void autoUpdater.checkForUpdates().catch(() => {});
  check();
  setInterval(check, SIX_HOURS);
}

export function restartToUpdate(): void {
  if (app.isPackaged) electronUpdater.autoUpdater.quitAndInstall(true, true);
}
