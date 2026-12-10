// Mapper browser guard (service worker). Blocks private and always-blocked targets.
self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  self.clients.claim();
});

function isBlocked(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return true;
  }
  const host = parsed.hostname.toLowerCase();
  // Always-blocked classes. Private and loopback hosts are handled by the
  // scope-aware fetch wrapper in the page.
  if (host === "169.254.169.254") {
    return true;
  }
  return false;
}

self.addEventListener("fetch", (event) => {
  if (isBlocked(event.request.url)) {
    event.respondWith(new Response("Blocked by Mapper browser guard.", { status: 403 }));
  }
});
