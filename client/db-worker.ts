/// <reference lib="webworker" />

/**
 * Unified Worker
 *
 * Handles SQLite operations, page rendering, API calls, and sync with server.
 * Consolidates db-worker, render-worker, and api-worker into one.
 */

import { getPrivateKey } from './lib/state-store.ts';
import { canonicalPublicJwkString, createSignedHeaders } from '../shared/signing.ts';
import { OPFS_DB_PATH, SYNC_DEBOUNCE_MS, SYNC_INTERVAL_MS } from '../shared/constants.ts';
import { renderPage } from '../shared/render.ts';
import { handleApiRequest } from '../api/index.ts';
import type { ApiContext } from '../api/index.ts';
import type { WorkerMessage, UserProfile } from '../shared/types.ts';
import type { UserContext } from '../shared/render.ts';

declare const sqlite3InitModule: any;
(globalThis as any).sqlite3InitModuleState = {
  sqlite3Dir: "/vendor/",
  urlParams: new Map(),
  debugModule: () => {},
};
importScripts("/vendor/sqlite3.js");
importScripts("/vendor/markdown-it.min.js");

let sqlite3: any = null;
let db: any = null;
const ports: MessagePort[] = [];
let pendingOps: Array<{ sql: string; params: any[] }> = [];
let lastSyncedAt = 0;
let syncInProgress = false;
let debounceTimer: number | null = null;
let isReady = false;
let messageQueue: Array<{ msg: WorkerMessage; port: MessagePort }> = [];

// DB adapter for render and API operations
const dbAdapter = {
  prepare(sql: string) {
    return {
      async get<T = any>(params: any[] = []): Promise<T | undefined> {
        const rows = execQuery<T>(sql, params);
        return rows[0];
      },
      async all<T = any>(params: any[] = []): Promise<T[]> {
        return execQuery<T>(sql, params);
      }
    };
  },
  exec(sql: string, options: { bind: any[] }) {
    return execQuery(sql, options.bind);
  }
};

function execQuery<T = any>(sql: string, params: any[] = []): T[] {
  if (!db) return [];
  return db.exec(sql, {
    bind: params,
    returnValue: 'resultRows',
    rowMode: 'object'
  });
}

async function getUserProfile(): Promise<UserProfile | null> {
  const privateKey = await getPrivateKey();
  if (!privateKey) return null;

  const pubkeyStr = canonicalPublicJwkString(privateKey);
  const rows = execQuery<{ name: string | null; image_url: string | null; is_admin: number }>(
    "SELECT name, image_url, is_admin FROM profiles WHERE pubkey_jwk = ?",
    [pubkeyStr]
  );

  if (rows.length === 0) return null;
  return {
    name: rows[0].name,
    image_url: rows[0].image_url,
    is_admin: rows[0].is_admin === 1,
  };
}

(self as any).onconnect = (e: MessageEvent) => {
  const port = e.ports[0];
  ports.push(port);

  port.addEventListener("message", (event: MessageEvent<WorkerMessage>) => {
    const msg = event.data;

    if (!isReady && msg.type !== "RESET_DB" && msg.type !== "PING_READY") {
      messageQueue.push({ msg, port });
      return;
    }

    processMessage(msg, port);
  });

  port.start();
  if (isReady) port.postMessage({ type: "DB_READY" });
};

function broadcast(message: WorkerMessage) {
  for (const port of ports) {
    try { port.postMessage(message); } catch { /* port closed */ }
  }
}

function processMessage(msg: WorkerMessage, port: MessagePort) {
  switch (msg.type) {
    case "DB_QUERY":
      handleQuery(msg, port);
      break;
    case "RESET_DB":
      handleResetDb();
      break;
    case "PING_READY":
      if (isReady) port.postMessage({ type: "DB_READY" });
      break;
    case "RENDER_PAGE":
      handleRender(msg, port);
      break;
    case "API_CALL":
      handleApi(msg, port);
      break;
  }
}

function handleQuery(msg: Extract<WorkerMessage, { type: "DB_QUERY" }>, port: MessagePort) {
  if (!db) {
    port.postMessage({ type: "DB_QUERY_RESULT", id: msg.id, error: "Database not initialized" });
    return;
  }

  try {
    const rows = execQuery(msg.sql, msg.params || []);
    port.postMessage({ type: "DB_QUERY_RESULT", id: msg.id, rows });
  } catch (error) {
    port.postMessage({ type: "DB_QUERY_RESULT", id: msg.id, error: (error as Error).message });
  }
}

async function handleRender(msg: Extract<WorkerMessage, { type: "RENDER_PAGE" }>, port: MessagePort) {
  try {
    const searchParams = new URLSearchParams(msg.searchParams);
    const profile = await getUserProfile();
    const ctx: UserContext = { profile };
    const html = await renderPage(dbAdapter, msg.pathname, searchParams, ctx, msg.isFragment);

    if (html === null) {
      port.postMessage({ type: 'RENDER_RESULT', id: msg.id, error: 'Route not found' });
      return;
    }

    port.postMessage({ type: 'RENDER_RESULT', id: msg.id, html });
  } catch (error) {
    port.postMessage({ type: 'RENDER_RESULT', id: msg.id, error: (error as Error).message });
  }
}

async function handleApi(msg: Extract<WorkerMessage, { type: "API_CALL" }>, port: MessagePort) {
  const ctx: ApiContext = {
    db: dbAdapter,
    pubkey_jwk: msg.pubkey_jwk || null,
    addPendingOp,
  };

  try {
    const result = await handleApiRequest(msg.path, msg.method, msg.body, ctx);

    port.postMessage({
      type: 'API_RESULT',
      id: msg.id,
      status: result.status,
      body: result.body,
      contentType: result.contentType
    });
  } catch (error) {
    port.postMessage({
      type: 'API_RESULT',
      id: msg.id,
      status: 500,
      body: `Error: ${(error as Error).message}`,
      contentType: 'text/plain'
    });
  }
}

function addPendingOp(sql: string, params: any[]) {
  pendingOps.push({ sql, params });
  if (debounceTimer !== null) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    syncPush().catch(console.error);
  }, SYNC_DEBOUNCE_MS);
}

async function doSync() {
  if (syncInProgress) return;
  syncInProgress = true;
  try {
    await syncPush();
    await syncPull();
  } catch (error) {
    console.error("[DB] Sync error:", error);
  } finally {
    syncInProgress = false;
  }
}

function startSyncLoop() {
  setTimeout(() => doSync(), 0);
  setInterval(() => doSync(), SYNC_INTERVAL_MS);
}

async function syncPush() {
  if (pendingOps.length === 0) return;

  const privateKey = await getPrivateKey();
  if (!privateKey) return;

  const bodyText = JSON.stringify({ ops: pendingOps.slice() });
  const url = new URL("/api/sync", self.location.origin);
  const signedHeaders = await createSignedHeaders(privateKey, url, "POST", bodyText);

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...signedHeaders },
    body: bodyText,
  });

  if (response.ok) {
    pendingOps = [];
  }
}

async function syncPull() {
  try {
    const res = await fetch(`/api/sync?since=${lastSyncedAt}`);
    if (!res.ok) return;

    const data = await res.json();

    db.exec("BEGIN TRANSACTION");
    try {
      // Sync tables using batch upsert pattern
      const tables = [
        { rows: data.settings, sql: "INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)",
          map: (r: any) => [r.key, r.value, r.updated_at] },
        { rows: data.posts, sql: "INSERT OR REPLACE INTO posts (id, slug, title, description, content_md, published, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          map: (r: any) => [r.id, r.slug, r.title, r.description, r.content_md, r.published, r.created_at, r.updated_at] },
        { rows: data.profiles, sql: "INSERT OR REPLACE INTO profiles (id, pubkey_jwk, name, image_url, is_admin, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
          map: (r: any) => [r.id, r.pubkey_jwk, r.name, r.image_url, r.is_admin, r.updated_at] },
        { rows: data.post_authors, sql: "INSERT OR REPLACE INTO post_authors (post_id, profile_id, updated_at) VALUES (?, ?, ?)",
          map: (r: any) => [r.post_id, r.profile_id, r.updated_at] },
        { rows: data.static_files, sql: "INSERT OR REPLACE INTO static_files (path, content, size, hash, updated_at) VALUES (?, ?, ?, ?, ?)",
          map: (r: any) => [r.path, r.content, r.size, r.hash, r.updated_at] },
      ];

      for (const { rows, sql, map } of tables) {
        for (const row of rows || []) {
          db.exec(sql, { bind: map(row) });
        }
      }

      lastSyncedAt = data.now;
      db.exec("INSERT OR REPLACE INTO meta (key, value) VALUES ('last_synced_at', ?)", {
        bind: [String(lastSyncedAt)]
      });

      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } catch (error) {
    console.error("[DB] Sync pull error:", error);
  }
}

async function downloadAndDeserializeDb(dbInstance: any): Promise<void> {
  const resp = await fetch("/db.sqlite");
  if (!resp.ok) throw new Error(`Failed to download database: ${resp.status}`);

  const buffer = await resp.arrayBuffer();
  const p = sqlite3.wasm.allocFromTypedArray(buffer);

  const rc = sqlite3.capi.sqlite3_deserialize(
    dbInstance.pointer, 'main', p, buffer.byteLength, buffer.byteLength,
    sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE
  );

  if (rc) throw new Error(`Failed to deserialize database: ${rc}`);
}

async function bootstrap() {
  try {
    sqlite3 = await sqlite3InitModule({
      print: console.info,
      printErr: console.error,
    });

    if (sqlite3.installOpfsSAHPoolVfs && sqlite3.oo1.OpfsDb) {
      await sqlite3.installOpfsSAHPoolVfs({
        name: 'opfs-sahpool',
        initialCapacity: 4,
        clearOnInit: false,
      });

      db = new sqlite3.oo1.OpfsDb(OPFS_DB_PATH);

      // Check if this is a fresh database that needs data
      const tables = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='meta'", {
        returnValue: 'resultRows'
      });
      if (tables.length === 0) {
        await downloadAndDeserializeDb(db);
      }
    } else {
      db = new sqlite3.oo1.DB();
      await downloadAndDeserializeDb(db);
    }

    const rows = db.exec("SELECT value FROM meta WHERE key = 'last_synced_at'", {
      returnValue: 'resultRows',
      rowMode: 'array'
    });
    if (rows.length > 0) lastSyncedAt = Number(rows[0][0]) || 0;

    isReady = true;

    for (const { msg, port } of messageQueue) {
      processMessage(msg, port);
    }
    messageQueue = [];

    broadcast({ type: "DB_READY" });
    startSyncLoop();
  } catch (error) {
    console.error("[DB] Bootstrap failed:", error);
  }
}

async function handleResetDb() {
  try {
    if (db) { db.close(); db = null; }

    if (sqlite3?.oo1?.OpfsDb) {
      try {
        const root = await navigator.storage.getDirectory();
        await root.removeEntry(OPFS_DB_PATH.substring(1));
      } catch { /* file may not exist */ }
    }
  } catch (error) {
    console.error("[DB] Reset error:", error);
  }
}

bootstrap();
