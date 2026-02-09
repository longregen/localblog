import { Database } from "jsr:@db/sqlite@0.13.0";
import { render } from "./render.ts";
import { PORT, DB_PATH, PUBLIC_DIR, CORS_HEADERS, MIME_TYPES } from './env.ts'
import { now, json, html } from './helpers.ts'

let db: Database;

async function handleCreatePost(req: Request): Promise<Response> {
  const formData = await req.formData();
  const title = formData.get("title") as string;
  const slug = formData.get("slug") as string;
  const content = formData.get("content") as string;
  const timestamp = now();

  db.prepare("INSERT INTO posts (slug, title, content_md, published, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)")
    .run(slug, title, content, timestamp, timestamp);

  return new Response(null, {
    status: 303,
    headers: { ...CORS_HEADERS, "Location": `/posts/${slug}` },
  });
}

async function initDatabase() {
  db = new Database(DB_PATH);
  const schema = await Deno.readTextFile("public/schema.sql");
  db.exec(schema);
  console.log(`[Server] Database initialized at ${DB_PATH}`);
}

function getMimeType(path: string): string {
  const ext = path.substring(path.lastIndexOf("."));
  return MIME_TYPES[ext] || "application/octet-stream";
}

async function serveStatic(pathname: string): Promise<Response> {
  let filePath = `${PUBLIC_DIR}${pathname}`;

  // If no extension, try adding .html
  if (!pathname.includes(".")) {
    filePath = `${PUBLIC_DIR}${pathname}.html`;
  }

  try {
    const data = await Deno.readFile(filePath);
    const headers = { ...CORS_HEADERS, "Content-Type": getMimeType(filePath) };

    headers["Cache-Control"] = "public, no-transform"; // TODO: Add max-age=31536000, immutable

    return new Response(data, { headers });
  } catch {
    // Try index.html for directories
    if (!pathname.includes(".")) {
      try {
        const indexPath = `${PUBLIC_DIR}${pathname}/index.html`;
        const data = await Deno.readFile(indexPath);
        return new Response(data, {
          headers: { ...CORS_HEADERS, "Content-Type": "text/html" },
        });
      } catch {
        // Fall through to 404
      }
    }
    return new Response("Not found", { status: 404, headers: CORS_HEADERS });
  }
}

function handleSyncGet(searchParams: URLSearchParams): Response {
  const since = Number(searchParams.get("since") || "0");

  const settings = db.prepare("SELECT * FROM settings WHERE updated_at > ?").all(since);
  const posts = db.prepare("SELECT * FROM posts WHERE updated_at > ?").all(since);
  const profiles = db.prepare("SELECT id, pubkey_jwk, name, image_url, is_admin, updated_at FROM profiles WHERE updated_at > ?").all(since);
  const postAuthors = db.prepare("SELECT * FROM post_authors WHERE updated_at > ?").all(since);
  const staticFiles = db.prepare("SELECT * FROM static_files WHERE updated_at > ?").all(since);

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

  let payload: { ops: { sql: string; params: unknown[] }[] };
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
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    console.error("[Server] Sync failed:", err);
    return json({ error: "Database operation failed" }, 500);
  }

  return json({ ok: true });
}

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const pathname = url.pathname;
  const host = url.host;

  // CORS preflight
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: CORS_HEADERS });
  }

  // Database download
  if (pathname === "/db.sqlite" && req.method === "GET") {
    try {
      const data = await Deno.readFile(DB_PATH);
      return new Response(data, {
        headers: { ...CORS_HEADERS, "Content-Type": "application/octet-stream" },
      });
    } catch {
      return new Response("Database not found", { status: 404, headers: CORS_HEADERS });
    }
  }

  // Sync API
  if (pathname === "/api/sync") {
    if (req.method === "GET") {
      return handleSyncGet(url.searchParams);
    }
    if (req.method === "POST") {
      return await handleSyncPost(req, host);
    }
  }

  // Index page
  if (pathname === "/" || pathname === "/index.html") {
    const posts = db.prepare("SELECT * FROM posts WHERE published = 1 ORDER BY created_at DESC").all() as { slug: string; title: string; content_md: string }[];
    return html(render.renderIndex(posts));
  }

  // New post form
  if (pathname === "/posts/new") {
    return html(render.renderNewPostForm());
  }

  // Create post
  if (pathname === "/posts" && req.method === "POST") {
    return await handleCreatePost(req);
  }

  // Post pages
  if (pathname.startsWith("/posts/") && !pathname.includes(".")) {
    const slug = pathname.slice(7);
    const post = db.prepare("SELECT * FROM posts WHERE slug = ?").get(slug) as { title: string; content_md: string } | undefined;
    const { html: content, status } = render.renderPost(post);
    return html(content, status);
  }

  // Static files
  return await serveStatic(pathname);
}

await initDatabase();
console.log(`[Server] Listening on http://localhost:${PORT}`);
Deno.serve({ port: PORT }, handler);
