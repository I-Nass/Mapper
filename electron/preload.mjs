import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("electronAPI", {
  scanPage: (payload) => ipcRenderer.invoke("mapper:scan", payload),
});
