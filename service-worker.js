"use strict";

// Conservative service worker for AtoZ TukGo PWA installability.
// Never caches API responses, authentication/session state, driver locations, or APK downloads.

const CACHE_PREFIX = "atoz-tukgo-";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX))
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || req.mode !== "navigate") {
    return;
  }

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/downloads/") ||
    url.pathname.endsWith(".apk")
  ) {
    return;
  }

  event.respondWith(
    fetch(req).catch(() => {
      return new Response(
        '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><meta name="theme-color" content="#0D9448"><title>AtoZ TukGo — Offline</title><style>body{font-family:system-ui,-apple-system,sans-serif;margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#F8FAFC;color:#0F172A;padding:24px;text-align:center}.card{max-width:420px;background:#fff;border:1px solid #E2E8F0;border-radius:16px;padding:28px;box-shadow:0 10px 28px rgba(15,23,42,.08)}h1{font-size:1.35rem;margin:0 0 10px}p{color:#475569;font-size:.95rem;line-height:1.5;margin:0 0 18px}button{background:#0D9448;color:#fff;border:0;border-radius:9999px;padding:12px 22px;font-weight:700;font-size:.95rem;cursor:pointer}</style></head><body><div class="card"><h1>You are offline</h1><p>AtoZ TukGo needs an internet connection to load live Tuk availability and maps. Check your connection and try again.</p><button type="button" onclick="window.location.reload()">Try Again</button></div></body></html>',
        {
          status: 503,
          statusText: "Service Unavailable",
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }
      );
    })
  );
});
