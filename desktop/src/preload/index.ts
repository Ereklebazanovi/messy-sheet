import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from "electron";
import type { DesktopApi, FileUpdate } from "../shared/api";

function subscribe<Message>(channel: string, listener: (message: Message) => void) {
  const handler = (_event: IpcRendererEvent, message: Message) => listener(message);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.off(channel, handler);
  };
}

const api: DesktopApi = {
  // The path comes from a file that the user dropped or chose. The page never sees it and cannot
  // make one up: a File created by a script has an empty path.
  follow: (file) => ipcRenderer.invoke("follow", webUtils.getPathForFile(file)),
  onUpdate: (listener) => subscribe<FileUpdate>("update", listener),
  openOutside: () => ipcRenderer.invoke("open-outside"),
  save: (suggestedName, bytes) => ipcRenderer.invoke("save", suggestedName, bytes),
  project: () => ipcRenderer.invoke("project"),
  chooseKey: () => ipcRenderer.invoke("choose-key"),
  forgetKey: () => ipcRenderer.invoke("forget-key"),
  readRecords: (target) => ipcRenderer.invoke("read-records", target),
  writeRecords: (writing) => ipcRenderer.invoke("write-records", writing),
  onUpdateReady: (listener) => subscribe("update-ready", listener),
  restartToUpdate: () => ipcRenderer.invoke("restart-to-update"),
};

contextBridge.exposeInMainWorld("desktop", api);
