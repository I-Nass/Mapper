import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App.tsx";
import "./styles.css";
import { installBrowserGuard } from "./guardedFetch.ts";

installBrowserGuard();

if ("serviceWorker" in navigator) {
  void navigator.serviceWorker.register("/guard-sw.js").catch(() => {
    // The guard still works through the fetch wrapper.
  });
}

const container = document.getElementById("root");
if (container === null) {
  throw new Error("Mapper could not find the root element.");
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
