import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("electronAPI", {
  scanPage: (payload) => ipcRenderer.invoke("mapper:scan", payload),
  crawl: (payload) => ipcRenderer.invoke("mapper:crawl", payload),
  startCrawl: (payload) => ipcRenderer.invoke("mapper:crawl-start", payload),
  cancelCrawl: (crawlId) => ipcRenderer.invoke("mapper:crawl-cancel", crawlId),
  onCrawlProgress: (listener) => {
    const handler = (_event, data) => listener(data);
    ipcRenderer.on("mapper:crawl-progress", handler);
    return () => ipcRenderer.removeListener("mapper:crawl-progress", handler);
  },
  fetchRoute: (payload) => ipcRenderer.invoke("mapper:fetch-route", payload),
  cloneSite: (payload) => ipcRenderer.invoke("mapper:clone-site", payload),
  cleanupSiteClone: (cloneId) => ipcRenderer.invoke("mapper:clone-cleanup", cloneId),
  fetchResource: (payload) => ipcRenderer.invoke("mapper:fetch-resource", payload),
  domainRecon: (payload) => ipcRenderer.invoke("mapper:domain-recon", payload),
  sshInventory: (payload) => ipcRenderer.invoke("mapper:ssh-inventory", payload),
  selectSshKey: () => ipcRenderer.invoke("mapper:select-ssh-key"),
  saveArtifacts: (payload) => ipcRenderer.invoke("mapper:save-artifacts", payload),
  captureAuth: (payload) => ipcRenderer.invoke("mapper:capture-auth", payload),
  whiteboxCorrelate: (payload) => ipcRenderer.invoke("mapper:whitebox-correlate", payload),
  selectDirectory: () => ipcRenderer.invoke("mapper:select-directory"),
  aiChat: (payload) => ipcRenderer.invoke("mapper:ai-chat", payload),
  aiTest: (payload) => ipcRenderer.invoke("mapper:ai-test", payload),
  aiSaveKey: (payload) => ipcRenderer.invoke("mapper:ai-save-key", payload),
  aiLoadKey: (provider) => ipcRenderer.invoke("mapper:ai-load-key", provider),
  aiClearKey: (provider) => ipcRenderer.invoke("mapper:ai-clear-key", provider),
  setPreviewNetworkLock: (on) => ipcRenderer.invoke("mapper:preview-lock", on),
  onMenuAction: (listener) => {
    const handler = (_event, action) => listener(action);
    ipcRenderer.on("mapper:menu-action", handler);
    return () => ipcRenderer.removeListener("mapper:menu-action", handler);
  },
});
