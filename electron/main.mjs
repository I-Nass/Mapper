/**
 * Electron shell (Section 10.1, Phase 4).
 *
 * Development: load the Vite dev server at 127.0.0.1:5173.
 * Otherwise: load the built files in dist/.
 *
 * The shell makes no network request. Every request goes through the guard
 * in src/core/net in a later phase, over IPC.
 */

import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, safeStorage, session, shell } from "electron";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

protocol.registerSchemesAsPrivileged([
  { scheme: "mapper-clone", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

/** Temporary offline clone directories keyed by cloneId. Offloaded on session end / quit. */
const activeCloneDirs = new Map();

function mimeForExt(ext) {
  switch (ext.toLowerCase()) {
    case ".html": return "text/html; charset=utf-8";
    case ".css": return "text/css; charset=utf-8";
    case ".svg": return "image/svg+xml";
    case ".png": return "image/png";
    case ".jpg":
    case ".jpeg": return "image/jpeg";
    case ".webp": return "image/webp";
    case ".gif": return "image/gif";
    case ".woff2": return "font/woff2";
    case ".woff": return "font/woff";
    case ".ttf": return "font/ttf";
    case ".json": return "application/json; charset=utf-8";
    default: return "application/octet-stream";
  }
}

function cleanupCloneDir(cloneId) {
  const dir = activeCloneDirs.get(cloneId);
  if (dir) {
    activeCloneDirs.delete(cloneId);
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

function cleanupAllCloneDirs() {
  for (const id of [...activeCloneDirs.keys()]) {
    cleanupCloneDir(id);
  }
}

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
  if (
    url.startsWith("file:") ||
    url.startsWith("data:") ||
    url.startsWith("blob:") ||
    url.startsWith("devtools:") ||
    url.startsWith("mapper-clone:")
  ) {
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

function aiKeyPath(provider) {
  const safe = String(provider || "default").replace(/[^a-z0-9_-]/gi, "");
  return join(app.getPath("userData"), `mapper-ai-key-${safe}.enc`);
}

ipcMain.handle("mapper:ai-save-key", (_event, payload) => {
  if (!safeStorage.isEncryptionAvailable()) {
    return { saved: false, reason: "OS keychain encryption is unavailable on this platform." };
  }
  const file = aiKeyPath(payload?.provider);
  mkdirSync(dirname(file), { recursive: true });
  const encrypted = safeStorage.encryptString(String(payload?.apiKey ?? ""));
  writeFileSync(file, encrypted);
  return { saved: true };
});

ipcMain.handle("mapper:ai-load-key", (_event, provider) => {
  const file = aiKeyPath(provider);
  if (!existsSync(file) || !safeStorage.isEncryptionAvailable()) return null;
  try {
    return safeStorage.decryptString(readFileSync(file));
  } catch {
    return null;
  }
});

ipcMain.handle("mapper:ai-clear-key", (_event, provider) => {
  const file = aiKeyPath(provider);
  if (existsSync(file)) {
    try { unlinkSync(file); } catch { /* ignore */ }
  }
  return true;
});

ipcMain.handle("mapper:ai-test", async (_event, payload) => {
  const { provider, apiKey, baseUrl } = payload ?? {};
  try {
    if (provider === "ollama") {
      const base = String(baseUrl || "http://127.0.0.1:11434").replace(/\/$/, "");
      const res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(8_000) });
      if (!res.ok) return { ok: false, message: `Ollama returned HTTP ${res.status}.` };
      const data = await res.json();
      const models = (data?.models ?? []).map((m) => m.name).filter(Boolean);
      return { ok: true, message: models.length ? `Connected to Ollama (${models.length} local model(s)).` : "Connected to Ollama (no models pulled yet).", models };
    }
    if (!String(apiKey ?? "").trim()) return { ok: false, message: "Enter an API key first." };
    return { ok: true, message: `Ready to connect to ${provider}. Send a message to verify model access.` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle("mapper:ai-chat", async (_event, payload) => {
  const { provider, model, apiKey, baseUrl, temperature, maxTokens, systemPrompt, messages } = payload ?? {};
  const key = String(apiKey ?? "").trim();
  const temp = typeof temperature === "number" ? temperature : 0.3;
  const maxT = typeof maxTokens === "number" ? maxTokens : 1500;
  if (provider !== "ollama" && key === "") {
    throw new Error("Paste an API key in Configure before sending a message.");
  }
  if (provider === "openai" || provider === "openrouter" || provider === "custom-openai") {
    const endpoint = baseUrl || (provider === "openrouter" ? "https://openrouter.ai/api/v1/chat/completions" : "https://api.openai.com/v1/chat/completions");
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, temperature: temp, max_tokens: maxT, messages: [{ role: "system", content: systemPrompt }, ...(messages ?? [])] }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) throw new Error(`Provider returned HTTP ${res.status}: ${(await res.text()).slice(0, 240)}`);
    const data = await res.json();
    return data?.choices?.[0]?.message?.content?.trim() || "(Empty response)";
  }
  if (provider === "anthropic") {
    const res = await fetch(baseUrl || "https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model, max_tokens: maxT, temperature: temp, system: systemPrompt, messages: messages ?? [] }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) throw new Error(`Anthropic returned HTTP ${res.status}: ${(await res.text()).slice(0, 240)}`);
    const data = await res.json();
    return (data?.content ?? []).map((c) => c.text ?? "").join("").trim() || "(Empty response)";
  }
  if (provider === "gemini") {
    const base = baseUrl || "https://generativelanguage.googleapis.com/v1beta";
    const url = `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        generationConfig: { temperature: temp, maxOutputTokens: maxT },
        contents: (messages ?? []).map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) throw new Error(`Gemini returned HTTP ${res.status}: ${(await res.text()).slice(0, 240)}`);
    const data = await res.json();
    return (data?.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim() || "(Empty response)";
  }
  const ollamaBase = String(baseUrl || "http://127.0.0.1:11434").replace(/\/$/, "");
  const res = await fetch(`${ollamaBase}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model, stream: false, options: { temperature: temp, num_predict: maxT }, messages: [{ role: "system", content: systemPrompt }, ...(messages ?? [])] }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`Ollama returned HTTP ${res.status}: ${(await res.text()).slice(0, 240)}`);
  const data = await res.json();
  return data?.message?.content?.trim() || "(Empty response)";
});

ipcMain.handle("mapper:select-ssh-key", async () => {
  const res = await dialog.showOpenDialog({ properties: ["openFile"], title: "Select SSH private key (path only; file is not imported)" });
  return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
});

ipcMain.handle("mapper:clone-site", async (_event, payload) => {
  const manifest = await runCli(coreScript("visual", "cloneSiteCli.ts"), payload);
  if (manifest && manifest.cloneId && manifest.tempDir) {
    activeCloneDirs.set(manifest.cloneId, manifest.tempDir);
  }
  return manifest;
});

ipcMain.handle("mapper:clone-cleanup", (_event, cloneId) => {
  if (cloneId === "all") cleanupAllCloneDirs();
  else if (cloneId) cleanupCloneDir(cloneId);
  return true;
});

ipcMain.handle("mapper:preview-lock", (_event, on) => {
  previewNetworkLock = on === true;
  return previewNetworkLock;
});

app.on("before-quit", () => {
  cleanupAllCloneDirs();
});

app.whenReady().then(() => {
  protocol.handle("mapper-clone", (request) => {
    try {
      const u = new URL(request.url);
      const cloneId = u.hostname;
      const baseDir = activeCloneDirs.get(cloneId);
      if (!baseDir) return new Response("Offline clone expired or offloaded.", { status: 404 });
      const rel = decodeURIComponent(u.pathname || "/").replace(/^\/+/, "");
      let candidate = rel ? resolve(baseDir, rel) : resolve(baseDir, "index.html");
      if (!candidate.startsWith(resolve(baseDir))) {
        return new Response("Forbidden path.", { status: 403 });
      }
      if (!existsSync(candidate) || !extname(candidate)) {
        const asIndex = resolve(baseDir, rel, "index.html");
        if (asIndex.startsWith(resolve(baseDir)) && existsSync(asIndex)) {
          candidate = asIndex;
        }
      }
      if (!existsSync(candidate)) {
        return new Response("Route or asset not present in temporary offline clone.", { status: 404 });
      }
      const data = readFileSync(candidate);
      return new Response(data, {
        status: 200,
        headers: { "content-type": mimeForExt(extname(candidate)) },
      });
    } catch {
      return new Response("Malformed clone URL.", { status: 400 });
    }
  });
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
