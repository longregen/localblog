/// <reference lib="webworker" />

/**
 * Simplified Service Worker
 *
 * Changes from original:
 * - Removed complex retry logic (retryWithBackoff) - workers are reliable
 * - Removed unused PendingRequest interface and pendingRequests Map
 * - Removed isValidMessage helper (inline simple checks)
 * - Simplified handler functions
 */

import { CORS_HEADERS, LOCAL_ROUTES, WORKER_TIMEOUT_MS } from '../shared/constants.ts';
import { getPrivateKey } from './lib/state-store.ts';
import { canonicalPublicJwkString } from '../shared/signing.ts';

const CACHE_NAME = "localblog-v2";
const VENDOR_ASSETS = [
  "/vendor/htmx.js",
  "/vendor/markdown-it.min.js",
  "/vendor/sqlite3.js",
  "/vendor/sqlite3.wasm",
  "/vendor/sqlite3-opfs-async-proxy.js"
];

declare const self: ServiceWorkerGlobalScope;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE_NAME);
      await cache.addAll(VENDOR_ASSETS);
    } catch (err) {
      console.error("[SW] Cache failed:", err);
    }
  })());
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(n => n !== CACHE_NAME).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

async function getBody(request: Request): Promise<string> {
  return request.method === "POST" || request.method === "PUT" ? await request.text() : "";
}

async function cacheFirst(request: Request): Promise<Response> {
  const cached = await caches.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(CACHE_NAME);
    cache.put(request, response.clone());
  }
  return response;
}

async function sendToClient<T>(type: string, payload: Record<string, unknown>, timeoutMs: number): Promise<T> {
  const clients = await self.clients.matchAll({ type: 'window' });
  if (clients.length === 0) throw new Error('No client available');

  const id = Math.random().toString(36).slice(2);
  const channel = new MessageChannel();

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      channel.port1.close();
      reject(new Error('Worker timeout'));
    }, timeoutMs);

    channel.port1.onmessage = (event) => {
      clearTimeout(timeout);
      channel.port1.close();
      if (event.data.error) {
        reject(new Error(event.data.error));
      } else {
        resolve(event.data);
      }
    };

    clients[0].postMessage({ type, id, ...payload }, [channel.port2]);
  });
}

async function handleRender(request: Request): Promise<Response> {
  const url = new URL(request.url);

  try {
    const result = await sendToClient<{ html?: string; error?: string }>(
      'RENDER_REQUEST',
      {
        pathname: url.pathname,
        searchParams: url.search.slice(1),
        isFragment: request.headers.get("HX-Request") === "true"
      },
      WORKER_TIMEOUT_MS
    );

    return new Response(result.html, {
      headers: { ...CORS_HEADERS, "Content-Type": "text/html; charset=utf-8" }
    });
  } catch {
    return fetch(request);
  }
}

async function handleApi(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const body = await getBody(request);
  const privateKey = await getPrivateKey();
  const pubkey_jwk = privateKey ? canonicalPublicJwkString(privateKey) : undefined;

  try {
    const result = await sendToClient<{ status: number; body: string; contentType: string }>(
      'API_WORKER_REQUEST',
      { path: url.pathname, method: request.method, body, pubkey_jwk },
      WORKER_TIMEOUT_MS
    );

    return new Response(result.body, {
      status: result.status,
      headers: { ...CORS_HEADERS, "Content-Type": result.contentType }
    });
  } catch (error) {
    return new Response(`Worker unavailable: ${(error as Error).message}`, {
      status: 503,
      headers: { ...CORS_HEADERS, "Content-Type": "text/plain" }
    });
  }
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Skip cross-origin, sync endpoint, and worker scripts (they need CSP headers)
  if (url.origin !== self.location.origin || url.pathname === "/api/sync") return;
  if (url.pathname === "/db-worker.js" || url.pathname === "/sw.js") return;

  if (url.pathname.startsWith("/api/")) {
    event.respondWith(handleApi(event.request));
  } else if (LOCAL_ROUTES.includes(url.pathname) || url.pathname.startsWith("/p/")) {
    event.respondWith(handleRender(event.request));
  } else {
    event.respondWith(cacheFirst(event.request));
  }
});
