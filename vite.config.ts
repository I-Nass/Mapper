import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Relative base, so the built files load from the file system inside Electron.
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks: {
          "react-vendor": ["react", "react-dom"],
          pglite: ["@electric-sql/pglite"],
        },
      },
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
  },
});
