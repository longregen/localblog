importScripts("/vendor/sqlite3.js");
importScripts("./render.js");

let db = null;
const bc = new BroadcastChannel("db-channel");
const fetchText = (url) => fetch(url).then(_ => _.text());

async function initDb() {
  const schema = await fetchText("/schema.sql");
  const sqlite3 = await sqlite3InitModule();
  if (!sqlite3.opfs) {
    console.error("[Worker] could not create db");
    throw new Error("no opfs");
  }
  db = new sqlite3.oo1.DB("/blog.db");
  db.exec(schema);
  await syncDb();
}

async function syncDb() {
  const lastSync = db.exec({
    sql: "SELECT value as timestamp FROM meta WHERE key = 'last_synced_at'",
    rowMode: "object",
    returnValue: "resultRows"
  })[0].timestamp;

  const response = await fetch(`/api/sync?since=${lastSync}`);
  if (response.ok) {
    const data = await response.json();
    db.exec("BEGIN TRANSACTION");
    try {
      for (const post of data.posts) {
        db.exec({
          sql: "INSERT OR REPLACE INTO posts (id, slug, title, description, content_md, published, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          bind: [post.id, post.slug, post.title, post.description, post.content_md, post.published, post.created_at, post.updated_at],
        });
      }
      for (const s of data.settings) {
        db.exec({
          sql: "INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)",
          bind: [s.key, s.value, s.updated_at],
        });
      }
      for (const p of data.profiles) {
        db.exec({
          sql: "INSERT OR REPLACE INTO profiles (id, pubkey_jwk, name, image_url, is_admin, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
          bind: [p.id, p.pubkey_jwk, p.name, p.image_url, p.is_admin, p.updated_at],
        });
      }
      for (const pa of data.post_authors) {
        db.exec({
          sql: "INSERT OR REPLACE INTO post_authors (post_id, profile_id, updated_at) VALUES (?, ?, ?)",
          bind: [pa.post_id, pa.profile_id, pa.updated_at],
        });
      }
      for (const sf of data.static_files) {
        db.exec({
          sql: "INSERT OR REPLACE INTO static_files (path, content, size, hash, updated_at) VALUES (?, ?, ?, ?, ?)",
          bind: [sf.path, sf.content, sf.size, sf.hash, sf.updated_at],
        });
      }
      db.exec({
        sql: "UPDATE meta SET value = ? WHERE key = 'last_synced_at'",
        bind: [String(data.now)],
      });
      db.exec("COMMIT");
      console.log("[Worker] Sync complete");
    } catch (err) {
      console.error("[Worker] Failed to sync:", err);
      db.exec("ROLLBACK");
    }
  }

  return db;
}

function handleQuery(respond, id, sql, params = []) {
  try {
    const results = [];
    db.exec({
      sql,
      bind: params,
      rowMode: "object",
      callback: (row) => results.push(row),
    });
    respond({ id, results });
  } catch (err) {
    respond({ id, error: err.message });
  }
}

function handleRender(respond, id, page, params) {
  try {
    let html, status = 200;
    if (page === "index") {
      const posts = [];
      db.exec({
        sql: "SELECT * FROM posts WHERE published = 1 ORDER BY created_at DESC",
        rowMode: "object",
        callback: (row) => posts.push(row),
      });
      html = self.render.renderIndex(posts);
    } else if (page === "post") {
      const posts = [];
      db.exec({
        sql: "SELECT * FROM posts WHERE slug = ?",
        bind: [params.slug],
        rowMode: "object",
        callback: (row) => posts.push(row),
      });
      const result = self.render.renderPost(posts[0]);
      html = result.html;
      status = result.status;
    } else if (page === "new-post-form") {
      html = self.render.renderNewPostForm();
    } else if (page === "create-post") {
      const now = Math.floor(Date.now() / 1000);
      db.exec({
        sql: "INSERT INTO posts (slug, title, content_md, published, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)",
        bind: [params.slug, params.title, params.content, now, now],
      });
      respond({ id, redirect: `/posts/${params.slug}`, type: "render" });
      return;
    }
    respond({ id, html, status, type: "render" });
  } catch (err) {
    respond({ id, error: err.message, type: "error" });
  }
}

function handleMessage(respond, data) {
  const { type, id, sql, params } = data;

  if (type === "db-query") {
    if (!db) {
      respond({ id, error: "Database not initialized", type: "error" });
      return;
    }
    handleQuery(respond, id, sql, params);
  } else if (type === "render") {
    if (!db) {
      respond({ id, error: "Database not initialized", type: "error" });
      return;
    }
    handleRender(respond, id, data.page, data.params);
  }
}

// Handle messages from BroadcastChannel (ServiceWorker)
bc.onmessage = (event) => {
  console.warn(`[W] Received broadcast: ${event.type}`, event);
  handleMessage((msg) => bc.postMessage(msg), event.data);
};

// Dedicated Worker - init DB then listen for messages
initDb().then(() => {
  // Handle direct messages from the page
  self.onmessage = (event) => {
    const port = event.ports[0];
    const respond = port ? (msg) => port.postMessage(msg) : (msg) => self.postMessage(msg);
    handleMessage(respond, event.data);
  };
  self.postMessage({ type: "ready" });
  bc.postMessage({ type: "ready" });
  console.log("[Worker] Ready");
}).catch((err) => {
  console.error("[Worker] Init failed:", err);
  self.postMessage({ type: "error", error: err.message });
});
