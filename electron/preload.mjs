import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("electronAPI", {
  scanPage: (payload) => ipcRenderer.invoke("mapper:scan", payload),
  crawl: (payload) => ipcRenderer.invoke("mapper:crawl", payload),
  fetchRoute: (payload) => ipcRenderer.invoke("mapper:fetch-route", payload),
  setPreviewNetworkLock: (on) => ipcRenderer.invoke("mapper:preview-lock", on),
});
