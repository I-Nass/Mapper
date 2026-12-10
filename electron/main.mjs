/**
 * Electron shell (Section 10.1, Phase 4).
 *
 * Development: load the Vite dev server at 127.0.0.1:5173.
 * Otherwise: load the built files in dist/.
 *
 * The shell makes no network request. Every request goes through the guard
 * in src/core/net in a later phase, over IPC.
 */

import { app, BrowserWindow, ipcMain, shell } from "electron";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const isDev = process.argv.includes("--dev");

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

ipcMain.handle("mapper:scan", async (_event, payload) => {
  const script = join(here, "..", "src", "core", "scan", "scanCli.ts");
  return await new Promise((resolve, reject) => {
    const child = spawn("node", ["--experimental-strip-types", script, JSON.stringify(payload ?? {})], {
      stdio: ["ignore", "pipe", "pipe"],
    });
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
        reject(new Error(stderr.trim() || `Scan process exited with code ${code}.`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  });
});

app.whenReady().then(() => {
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
