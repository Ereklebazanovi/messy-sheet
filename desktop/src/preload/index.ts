import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from "electron";
import type { DesktopApi, FileUpdate } from "../shared/api";

const api: DesktopApi = {
  // The path comes from a file that the user dropped or chose. The page never sees it and cannot
  // make one up: a File created by a script has an empty path.
  follow: (file) => ipcRenderer.invoke("follow", webUtils.getPathForFile(file)),
  onUpdate(listener) {
    const handler = (_event: IpcRendererEvent, update: FileUpdate) => listener(update);
    ipcRenderer.on("update", handler);
    return () => ipcRenderer.off("update", handler);
  },
  openOutside: () => ipcRenderer.invoke("open-outside"),
  save: (suggestedName, bytes) => ipcRenderer.invoke("save", suggestedName, bytes),
};

contextBridge.exposeInMainWorld("desktop", api);
