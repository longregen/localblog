import { Database } from "jsr:@db/sqlite@0.11";
import { createSyncDbAdapter } from "./db-adapter.ts";
import { renderPage } from "../shared/render.ts";
import type { UserContext } from "../shared/render.ts";
import { canonicalString, verifyCanonical, canonicalPublicJwkString } from "../shared/signing.ts";
import { base64ToJwk } from "../shared/base64.ts";
import { now } from "../shared/time.ts";
import { REQUEST_FRESHNESS_WINDOW_MS, CORS_HEADERS, STATIC_FILE_PATHS, STATIC_FILE_PREFIXES } from "../shared/constants.ts";
import type { MarkdownIt } from "../shared/types.ts";
import { handleApiRequest } from "../api/index.ts";
import type { ApiContext } from "../api/index.ts";

// Load markdown-it (UMD module that assigns to self/window/exports)
const markdownItPath = new URL("../client/vendor/markdown-it.min.js", import.meta.url).pathname;
const markdownItCode = await Deno.readTextFile(markdownItPath);
const self = globalThis;
new Function("self", markdownItCode)(self);
(globalThis as any).markdownit = (globalThis as any).markdownit as MarkdownIt;

// Config
const DB_PATH = Deno.env.get("LOCALBLOG_DB_PATH") || "./blog.sqlite";
const SCHEMA = Deno.readTextFileSync("./shared/schema.sql");

const ADMIN_PUBLIC_JWK: JsonWebKey | null = (() => {
  const envKey = Deno.env.get("LOCALBLOG_ADMIN_JWK");
  if (!envKey) {
    console.warn("[Server] LOCALBLOG_ADMIN_JWK not set - run: nix run .#generate-key");
    return null;
  }
  try {
    return base64ToJwk(envKey);
  } catch {
    console.error("[Server] Invalid admin key format");
    return null;
  }
})();

const MIME_TYPES: Record<string, string> = {
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/manifest+json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
};

let db: Database;
let dbAdapter: ReturnType<typeof createSyncDbAdapter>;

async function initDatabase() {
  db = new Database(DB_PATH);
  db.exec(SCHEMA);
  dbAdapter = createSyncDbAdapter(db);

  if (ADMIN_PUBLIC_JWK) {
    const pubkeyStr = canonicalPublicJwkString(ADMIN_PUBLIC_JWK);
    const existing = await dbAdapter.prepare("SELECT id FROM profiles WHERE pubkey_jwk = ?").get([pubkeyStr]);

    if (!existing) {
      const stmt = db.prepare(
        "INSERT INTO profiles (pubkey_jwk, name, image_url, is_admin, updated_at) VALUES (?, ?, ?, 1, ?)"
      );
      stmt.run(pubkeyStr, "Admin", "", now());
      stmt.finalize();
    }
  }
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
  });
}

// Verify signed request - shared by sync POST and could be reused
async function verifySignedRequest(
  req: Request,
  host: string,
  pathname: string,
  bodyText: string
): Promise<{ verified: boolean; error?: string }> {
  if (!ADMIN_PUBLIC_JWK) {
    return { verified: false, error: "Admin key not configured" };
  }

  const xDate = req.headers.get("X-Date") ?? "";
  const nonce = req.headers.get("X-Nonce") ?? "";
  const sig = req.headers.get("X-Signature") ?? "";

  const dateMs = Date.parse(xDate);
  if (!dateMs || Math.abs(Date.now() - dateMs) > REQUEST_FRESHNESS_WINDOW_MS) {
    return { verified: false, error: "Request date is stale or invalid" };
  }

  const canonical = canonicalString({
    domain: host,
    path: pathname,
    method: req.method,
    date: xDate,
    nonce,
    body: bodyText,
  });

  try {
    const verified = await verifyCanonical(ADMIN_PUBLIC_JWK, canonical, sig);
    return { verified, error: verified ? undefined : "Invalid signature" };
  } catch {
    return { verified: false, error: "Signature verification failed" };
  }
}

async function handleSyncGet(searchParams: URLSearchParams): Promise<Response> {
  const since = Number(searchParams.get("since") || "0");

  const [settings, posts, profiles, postAuthors, staticFiles] = await Promise.all([
    dbAdapter.prepare("SELECT * FROM settings WHERE updated_at > ?").all([since]),
    dbAdapter.prepare("SELECT * FROM posts WHERE updated_at > ?").all([since]),
    dbAdapter.prepare("SELECT id, pubkey_jwk, name, image_url, is_admin, updated_at FROM profiles WHERE updated_at > ?").all([since]),
    dbAdapter.prepare("SELECT * FROM post_authors WHERE updated_at > ?").all([since]),
    dbAdapter.prepare("SELECT * FROM static_files WHERE updated_at > ?").all([since]),
  ]);

  return json({
    settings,
    posts,
    profiles,
    post_authors: postAuthors,
    static_files: staticFiles,
    now: now(),
  });
}

async function handleSyncPost(req: Request, host: string): Promise<Response> {
  const bodyText = await req.text();

  const { verified, error } = await verifySignedRequest(req, host, "/api/sync", bodyText);
  if (!verified) {
    return json({ error }, error === "Admin key not configured" ? 503 : 401);
  }

  let payload: { ops: { sql: string; params: any[] }[] };
  try {
    payload = JSON.parse(bodyText);
  } catch {
    return json({ error: "Invalid JSON payload" }, 400);
  }

  try {
    db.exec("BEGIN TRANSACTION");
    for (const op of payload.ops) {
      const stmt = db.prepare(op.sql);
      stmt.run(...op.params);
      stmt.finalize();
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    console.error("[Server] Sync failed:", err);
    return json({ error: "Database operation failed" }, 500);
  }

  return json({ ok: true });
}

async function handleServerApiRequest(req: Request, host: string, pathname: string): Promise<Response> {
  const bodyText = req.method === "POST" || req.method === "PUT" ? await req.text() : "";

  // Verify signature for authenticated requests
  let pubkey_jwk: string | null = null;
  if (req.headers.get("X-Signature") && ADMIN_PUBLIC_JWK) {
    const { verified } = await verifySignedRequest(req, host, pathname, bodyText);
    if (verified) {
      pubkey_jwk = canonicalPublicJwkString(ADMIN_PUBLIC_JWK);
    }
  }

  const ctx: ApiContext = {
    db: {
      exec(sql: string, options: { bind: any[] }) {
        const stmt = db.prepare(sql);
        const rows = stmt.all(...options.bind);
        stmt.finalize();
        return rows;
      }
    },
    pubkey_jwk,
  };

  const result = await handleApiRequest(pathname, req.method, bodyText, ctx);

  return new Response(result.body, {
    status: result.status,
    headers: { ...CORS_HEADERS, "Content-Type": result.contentType },
  });
}

async function serveStaticFile(pathname: string): Promise<Response | null> {
  const isStatic = STATIC_FILE_PATHS.includes(pathname) ||
    STATIC_FILE_PREFIXES.some(p => pathname.startsWith(p));

  if (!isStatic) return null;

  try {
    const data = await Deno.readFile("./client" + pathname);
    const ext = pathname.substring(pathname.lastIndexOf('.'));

    return new Response(data, {
      headers: {
        ...CORS_HEADERS,
        "Content-Type": MIME_TYPES[ext] || 'application/octet-stream',
        ...(pathname.startsWith("/vendor/") && { "Cache-Control": "public, max-age=31536000, immutable" }),
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

async function handleRequest(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const { pathname, searchParams, host } = url;

  if (req.method === "OPTIONS") {
    return new Response(null, { headers: CORS_HEADERS });
  }

  // Sync endpoints
  if (pathname === "/api/sync") {
    return req.method === "GET"
      ? handleSyncGet(searchParams)
      : handleSyncPost(req, host);
  }

  // Other API endpoints
  if (pathname.startsWith("/api/")) {
    return handleServerApiRequest(req, host, pathname);
  }

  // Database download
  if (pathname === "/db.sqlite" && req.method === "GET") {
    try {
      const data = await Deno.readFile(DB_PATH);
      return new Response(data, {
        headers: { ...CORS_HEADERS, "Content-Type": "application/octet-stream" },
      });
    } catch {
      return new Response("Database not found", { status: 404 });
    }
  }

  // Static files
  const staticResponse = await serveStaticFile(pathname);
  if (staticResponse) return staticResponse;

  // Page rendering
  if (req.method === "GET") {
    const ctx: UserContext = { profile: null };
    const isFragment = req.headers.get("HX-Request") === "true";
    const html = await renderPage(dbAdapter, pathname, searchParams, ctx, isFragment);

    if (html === null) return new Response("Not found", { status: 404 });

    return new Response(html, {
      headers: { ...CORS_HEADERS, "Content-Type": "text/html; charset=utf-8" },
    });
  }

  return new Response("Not found", { status: 404 });
}

await initDatabase();

const port = Number(Deno.env.get("PORT") || "8000");
console.info(`[Server] Starting on http://localhost:${port}`);

Deno.serve({ port }, handleRequest);
