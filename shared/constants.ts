export const OPFS_DB_PATH = "/blog.db";

export const SYNC_DEBOUNCE_MS = 100;
export const SYNC_INTERVAL_MS = 10_000;
export const DB_QUERY_TIMEOUT_MS = 4_000;
export const REQUEST_FRESHNESS_WINDOW_MS = 5 * 60 * 1000;

export const WORKER_TIMEOUT_MS = 2_000;

export const CORS_HEADERS = {
  "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Date, X-Nonce, X-Signature",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
};

export const LOCAL_ROUTES = ["/", "/admin", "/login", "/profile", "/admin/post", "/admin/post/new", "/file-editor"];

export const STATIC_FILE_PATHS = ["/main.js", "/db-worker.js", "/sw.js", "/manifest.json", "/favicon.ico", "/sqlite3.wasm"];
export const STATIC_FILE_PREFIXES = ["/icon-", "/styles/", "/vendor/"];
