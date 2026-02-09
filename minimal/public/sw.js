const CACHE_NAME = "blog-v7";
const STATIC_ASSETS = [
  "/style.css",
  "/app.js",
  "/db.js",
  "/schema.sql",
  "/render.js",
  "/worker.js",
  "/worker.js?sqlite3.dir=vendor",
  "/vendor/sqlite3.js",
  "/vendor/sqlite3.wasm",
  "/vendor/sqlite3-opfs-async-proxy.js",
];

const bc = new BroadcastChannel("db-channel");
const pendingRequests = new Map();
let requestId = 0;
let workerReady = false;
let workerReadyResolve = null;

bc.onmessage = (e) => {
  if (e.data.type === "ready") {
    workerReady = true;
    if (workerReadyResolve) {
      workerReadyResolve();
      workerReadyResolve = null;
    }
    return;
  }
  const { id, html, status, redirect, error } = e.data;
  const resolver = pendingRequests.get(id);
  if (resolver) {
    pendingRequests.delete(id);
    if (error) resolver.reject(new Error(error));
    else resolver.resolve({ html, status, redirect });
  }
};

function renderFromWorker(page, params = {}, timeoutMs = 1000) {
  const id = ++requestId;
  return new Promise((resolve, reject) => {
    pendingRequests.set(id, { resolve, reject });
    bc.postMessage({ type: "render", id, page, params });

    const fail = () => {
      if (pendingRequests.has(id)) {
        pendingRequests.delete(id);
        workerReady = false;
        reject(new Error("Worker render timeout"));
      }
    }

    setTimeout(() => {
      if (pendingRequests.has(id)) {
        bc.postMessage({ type: "render-request", id, page, params });
        setTimeout(fail, timeoutMs)
      }
    }, timeoutMs);
  });
}

const HTML_HEADERS = {
  "Content-Type": "text/html",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp"
};

async function respondWithWorkerOrNetwork(page, params, request) {
  // If worker isn't ready, go straight to network
  if (!workerReady) {
    return fetch(request);
  }

  try {
    const result = await renderFromWorker(page, params);

    if (result.redirect) {
      return Response.redirect(result.redirect, 303);
    }

    return new Response(result.html, {
      status: result.status || 200,
      headers: HTML_HEADERS,
    });
  } catch (err) {
    // Worker failed — fall back to the server
    console.warn("[SW] Worker unavailable, falling back to network:", err.message);
    return fetch(request);
  }
}

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(STATIC_ASSETS).catch((err) => {
        console.error("[SW] Failed to cache assets during install:", err);
      })
    )
  );
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);

  if (STATIC_ASSETS.includes(url.pathname) || url.pathname.startsWith("/vendor/")) {
    e.respondWith(
      caches.match(e.request).then((cached) => cached || fetch(e.request))
    );
    return;
  }

  // Index page
  if (url.pathname === "/" || url.pathname === "/index.html") {
    e.respondWith(respondWithWorkerOrNetwork("index", {}, e.request));
    return;
  }

  // New post form
  if (url.pathname === "/posts/new") {
    e.respondWith(respondWithWorkerOrNetwork("new-post-form", {}, e.request));
    return;
  }

  // Create post
  if (url.pathname === "/posts" && e.request.method === "POST") {
    e.respondWith(
      e.request.formData().then((formData) => {
        const params = {
          title: formData.get("title"),
          slug: formData.get("slug"),
          content: formData.get("content"),
        };
        return respondWithWorkerOrNetwork("create-post", params, e.request);
      }).catch((err) => {
        console.error("[SW] Failed to create post:", err);
        return fetch(e.request);
      })
    );
    return;
  }

  // View post
  if (url.pathname.startsWith("/posts/") && !url.pathname.includes(".")) {
    const slug = url.pathname.slice("/posts/".length);
    e.respondWith(respondWithWorkerOrNetwork("post", { slug }, e.request));
    return;
  }

  // Everything else - network first
  e.respondWith(
    fetch(e.request).then((response) => {
      if (response.ok && e.request.method === "GET") {
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(e.request, clone));
      }
      return response;
    }).catch(() => caches.match(e.request).then((cached) => {
      if (cached) {
        // Add COOP/COEP headers to cached response
        const headers = new Headers(cached.headers);
        headers.set('Cross-Origin-Opener-Policy', 'same-origin');
        headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
        return new Response(cached.body, {
          status: cached.status,
          statusText: cached.statusText,
          headers: headers
        });
      }
      return cached;
    }))
  );
});
