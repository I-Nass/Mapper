/**
 * Bundle the Node-side CLI entrypoints from src/core into standalone ESM
 * (.mjs) files in dist-core/ so packaged Electron builds run them with
 * ELECTRON_RUN_AS_NODE=1 without requiring an external Node.js installation.
 */

import { mkdirSync } from "node:fs";
import { build } from "esbuild";

const entryPoints = {
  scanCli: "src/core/scan/scanCli.ts",
  crawlCli: "src/core/discovery/crawlCli.ts",
  routeCli: "src/core/visual/routeCli.ts",
  cloneSiteCli: "src/core/visual/cloneSiteCli.ts",
  resourceCli: "src/core/net/resourceCli.ts",
  saveArtifactsCli: "src/core/db/saveArtifactsCli.ts",
  authCaptureCli: "src/core/net/authCaptureCli.ts",
  whiteboxCli: "src/core/analysis/whiteboxCli.ts",
  sshInventoryCli: "src/core/server/sshInventoryCli.ts",
};

mkdirSync("dist-core", { recursive: true });

await build({
  entryPoints,
  outdir: "dist-core",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  outExtension: { ".js": ".mjs" },
  external: ["playwright", "electron"],
  sourcemap: false,
  minify: false,
  logLevel: "info",
});
