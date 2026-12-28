/**
 * Electron shell (Section 10.1, Phase 4).
 *
 * Development: load the Vite dev server at 127.0.0.1:5173.
 * Otherwise: load the built files in dist/.
 *
 * The shell makes no network request. Every request goes through the guard
 * in src/core/net in a later phase, over IPC.
 */

import { app, BrowserWindow, dialog, ipcMain, Menu, session, shell } from "electron";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const isDev = process.argv.includes("--dev");

/**
 * Execute-mode kill switch. While the operator looks at an "attempt to execute"
 * preview, Mapper cancels every renderer request except the app itself. The
 * frame's own policy already blocks loads; this is the belt-and-braces layer
 * that also stops self-navigation and beacons.
 */
let previewNetworkLock = false;

function isAppRequest(url) {
  if (url.startsWith("file:") || url.startsWith("data:") || url.startsWith("blob:") || url.startsWith("devtools:")) {
    return true;
  }
  return isDev && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(url);
}

function installPreviewNetworkLock() {
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    if (previewNetworkLock && !isAppRequest(details.url)) {
      callback({ cancel: true });
      return;
    }
    callback({});
  });
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: "#f6f8fb",
    title: "Mapper",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: join(here, "preload.mjs"),
    },
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    // Mapper opens no external page inside the app.
    void shell.openExternal(url);
    return { action: "deny" };
  });

  if (isDev) {
    void window.loadURL("http://127.0.0.1:5173");
  } else {
    void window.loadFile(join(here, "..", "dist", "index.html"));
  }
}

function installApplicationMenu() {
  const sendAction = (action) => {
    const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    window?.webContents.send("mapper:menu-action", action);
  };
  const template = [
    {
      label: "File",
      submenu: [
        { label: "New scan", accelerator: "CmdOrCtrl+N", click: () => sendAction("new-scan") },
        { label: "Reports", click: () => sendAction("reports") },
        { type: "separator" },
        process.platform === "darwin" ? { role: "close" } : { role: "quit" },
      ],
    },
    {
      label: "Edit",
      submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }],
    },
    {
      label: "View",
      submenu: [
        { label: "Reload Mapper", accelerator: "CmdOrCtrl+R", click: () => (BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0])?.webContents.reload() },
        { type: "separator" },
        { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { role: "togglefullscreen" },
      ],
    },
    {
      label: "Settings",
      submenu: [{ label: "Preferences…", accelerator: "CmdOrCtrl+,", click: () => sendAction("settings") }],
    },
    { label: "Help", submenu: [{ label: "Mapper Help", click: () => sendAction("help") }, { label: "About Mapper", click: () => sendAction("about") }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function spawnCore(script, args, stdio) {
  if (app.isPackaged) {
    return spawn(process.execPath, [script, ...args], {
      stdio,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    });
  }
  return spawn("node", ["--experimental-strip-types", script, ...args], { stdio });
}

function runCli(script, payload) {
  return new Promise((resolve, reject) => {
    const child = spawnCore(script, [JSON.stringify(payload ?? {})], ["ignore", "pipe", "pipe"]);
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `Mapper process exited with code ${code}.`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  });
}

function coreScript(...segments) {
  if (app.isPackaged) {
    const file = segments[segments.length - 1].replace(/\.ts$/, ".mjs");
    return join(process.resourcesPath, "dist-core", file);
  }
  return join(here, "..", "src", "core", ...segments);
}

ipcMain.handle("mapper:scan", (_event, payload) =>
  runCli(coreScript("scan", "scanCli.ts"), payload),
);

ipcMain.handle("mapper:crawl", (_event, payload) =>
  runCli(coreScript("discovery", "crawlCli.ts"), payload),
);

const activeCrawls = new Map();

ipcMain.handle("mapper:crawl-start", (event, payload) => {
  const crawlId = typeof payload?.crawlId === "string" ? payload.crawlId : String(Date.now());
  const script = coreScript("discovery", "crawlCli.ts");
  return new Promise((resolve, reject) => {
    const child = spawnCore(
      script,
      [JSON.stringify({ ...(payload ?? {}), streamProgress: true })],
      ["pipe", "pipe", "pipe"],
    );
    activeCrawls.set(crawlId, child);
    let buffer = "";
    let stderr = "";
    let finalResult = null;

    child.stdout.on("data", (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (line.trim() === "") continue;
        try {
          const msg = JSON.parse(line);
          if (msg.type === "progress") {
            event.sender.send("mapper:crawl-progress", { crawlId, progress: msg.progress });
          } else if (msg.type === "result") {
            finalResult = msg.result;
          }
        } catch {
          // Ignore malformed line.
        }
      }
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("error", (err) => {
      activeCrawls.delete(crawlId);
      reject(err);
    });

    child.on("close", (code) => {
      activeCrawls.delete(crawlId);
      if (buffer.trim() !== "" && finalResult === null) {
        try {
          const msg = JSON.parse(buffer.trim());
          if (msg.type === "result") finalResult = msg.result;
        } catch {
          // Ignore.
        }
      }
      if (code !== 0 && finalResult === null) {
        reject(new Error(stderr.trim() || `Mapper process exited with code ${code}.`));
        return;
      }
      resolve(finalResult);
    });
  });
});

ipcMain.handle("mapper:crawl-cancel", (_event, crawlId) => {
  const child = activeCrawls.get(crawlId);
  if (!child) return false;
  try {
    child.stdin.write("cancel\n");
    setTimeout(() => {
      if (activeCrawls.has(crawlId)) {
        child.kill();
      }
    }, 1500);
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle("mapper:fetch-route", (_event, payload) =>
  runCli(coreScript("visual", "routeCli.ts"), payload),
);

ipcMain.handle("mapper:fetch-resource", (_event, payload) =>
  runCli(coreScript("net", "resourceCli.ts"), payload),
);

ipcMain.handle("mapper:domain-recon", (_event, payload) =>
  runCli(coreScript("domain", "reconCli.ts"), payload),
);

ipcMain.handle("mapper:ssh-inventory", (_event, payload) =>
  runCli(coreScript("server", "sshInventoryCli.ts"), payload),
);

ipcMain.handle("mapper:save-artifacts", (_event, payload) => {
  const script = coreScript("db", "saveArtifactsCli.ts");
  return new Promise((resolve, reject) => {
    const child = spawnCore(script, [], ["pipe", "pipe", "pipe"]);
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `Mapper process exited with code ${code}.`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
    child.stdin.write(JSON.stringify({ ...(payload ?? {}), baseDir: join(app.getPath("userData"), "artifacts") }));
    child.stdin.end();
  });
});

ipcMain.handle("mapper:capture-auth", (_event, payload) =>
  runCli(coreScript("net", "authCaptureCli.ts"), payload),
);

ipcMain.handle("mapper:whitebox-correlate", (_event, payload) =>
  runCli(coreScript("analysis", "whiteboxCli.ts"), payload),
);

ipcMain.handle("mapper:select-directory", async () => {
  const res = await dialog.showOpenDialog({
    properties: ["openDirectory"],
    title: "Select local backend repository folder",
  });
  return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
});

ipcMain.handle("mapper:select-ssh-key", async () => {
  const res = await dialog.showOpenDialog({ properties: ["openFile"], title: "Select SSH private key (path only; file is not imported)" });
  return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
});

ipcMain.handle("mapper:preview-lock", (_event, on) => {
  previewNetworkLock = on === true;
  return previewNetworkLock;
});

app.whenReady().then(() => {
  installPreviewNetworkLock();
  installApplicationMenu();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
