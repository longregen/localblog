import type { MarkdownIt, DB } from './types.ts';

const UNAUTHORIZED = "<p>Unauthorized - Admin access required</p>";

export interface UserContext {
  profile: { name?: string | null; image_url?: string | null; is_admin: boolean } | null;
}

// Utilities
export function htmlEscape(s: any): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderMarkdown(md: string): string {
  const mdLib: MarkdownIt = (typeof self !== 'undefined' && (self as any).markdownit) ||
                            (typeof globalThis !== 'undefined' && (globalThis as any).markdownit);
  return mdLib().render(md);
}

function renderAuthors(authors: Array<{ name: string | null; image_url: string | null }>, imgSize = 20): string {
  if (authors.length === 0) return "";
  return authors.map(a => {
    const name = a.name || "Anonymous";
    const imgHtml = a.image_url && a.name
      ? `<img src="${htmlEscape(a.image_url)}" alt="${htmlEscape(name)}" style="width:${imgSize}px;height:${imgSize}px;border-radius:50%;vertical-align:middle;margin-right:${Math.round(imgSize/5)}px;">`
      : "";
    return `${imgHtml}${htmlEscape(name)}`;
  }).join(", ");
}

async function getSettings(db: DB) {
  const rows = await db.prepare("SELECT key, value FROM settings").all<{ key: string; value: string }>();
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = r.value;
  return {
    title: map["blog_title"] ?? "My Local-First Blog",
    description: map["blog_description"] ?? "",
  };
}

// Main render function
export async function renderPage(
  db: DB,
  pathname: string,
  searchParams: URLSearchParams,
  ctx: UserContext,
  isFragment: boolean
): Promise<string | null> {
  let fragment: string | null = null;

  // Route matching and rendering
  if (pathname === "/") {
    fragment = await renderHome(db);
  } else if (pathname === "/login") {
    fragment = renderLogin();
  } else if (pathname === "/profile") {
    fragment = ctx.profile ? renderProfile(ctx.profile) : "<p>Not logged in</p>";
  } else if (pathname === "/admin") {
    fragment = ctx.profile?.is_admin ? await renderAdmin(db) : UNAUTHORIZED;
  } else if (pathname === "/admin/post" || pathname === "/admin/post/new") {
    if (!ctx.profile?.is_admin) {
      fragment = UNAUTHORIZED;
    } else {
      const id = pathname === "/admin/post" ? searchParams.get("id") : null;
      fragment = await renderPostEditor(db, id ? Number(id) : null);
    }
  } else if (pathname === "/file-editor") {
    fragment = ctx.profile?.is_admin ? await renderFileEditor(db) : UNAUTHORIZED;
  } else if (pathname.startsWith("/p/")) {
    const slug = decodeURIComponent(pathname.slice(3));
    fragment = await renderPost(db, slug);
  }

  if (fragment === null) return null;
  return isFragment ? fragment : await renderLayout(fragment, ctx, db);
}

// Layout
async function renderLayout(body: string, ctx: UserContext, db: DB): Promise<string> {
  const settings = await getSettings(db);
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="theme-color" content="#000000">
    <meta name="description" content="${htmlEscape(settings.description)}">
    <link rel="manifest" href="/manifest.json">
    <link rel="icon" href="/favicon.ico">
    <link rel="stylesheet" href="/styles/styles.css">
    <title>${htmlEscape(settings.title)}</title>
    <script src="/vendor/htmx.js"></script>
    <script type="module" src="/main.js"></script>
  </head>
  <body>
    <header>
      <div class="header-left">
        <a href="/">Home</a>
      </div>
      <nav id="header-nav" class="header-right"></nav>
    </header>
    <main id="main">
      ${body}
    </main>
  </body>
</html>`;
}

// Pages
async function renderHome(db: DB): Promise<string> {
  const settings = await getSettings(db);
  const posts = await db.prepare(`
    SELECT p.id, p.slug, p.title, p.description, p.created_at
    FROM posts p WHERE p.published = 1 ORDER BY p.created_at DESC
  `).all<{ id: number; slug: string; title: string; description: string; created_at: number }>();

  if (posts.length === 0) {
    return `
<h1>${htmlEscape(settings.title)}</h1>
<p>${htmlEscape(settings.description)}</p>
<p>No posts yet.</p>`;
  }

  const postIds = posts.map(p => p.id);
  const allAuthors = await db.prepare(`
    SELECT pa.post_id, prof.name, prof.image_url FROM post_authors pa
    JOIN profiles prof ON pa.profile_id = prof.id
    WHERE pa.post_id IN (${postIds.map(() => '?').join(',')})
    ORDER BY prof.name
  `).all<{ post_id: number; name: string | null; image_url: string | null }>(postIds);

  const authorsByPost = new Map<number, Array<{ name: string | null; image_url: string | null }>>();
  for (const a of allAuthors) {
    if (!authorsByPost.has(a.post_id)) authorsByPost.set(a.post_id, []);
    authorsByPost.get(a.post_id)!.push({ name: a.name, image_url: a.image_url });
  }

  const items = posts.map(p => {
    const authors = authorsByPost.get(p.id) || [];
    const date = new Date(p.created_at * 1000).toISOString().slice(0, 10);
    const authorHtml = renderAuthors(authors, 20);
    return `
<article>
  <h2><a href="/p/${encodeURIComponent(p.slug)}">${htmlEscape(p.title)}</a></h2>
  <div>${htmlEscape(date)}${authorHtml ? ` &middot; ${authorHtml}` : ""}</div>
  <p>${htmlEscape(p.description)}</p>
</article>`;
  });

  return `
<h1>${htmlEscape(settings.title)}</h1>
<p>${htmlEscape(settings.description)}</p>
${items.join("\n")}`;
}

async function renderPost(db: DB, slug: string): Promise<string> {
  const row = await db.prepare(`
    SELECT id, title, description, content_md, created_at, published
    FROM posts WHERE slug = ?
  `).get<{ id: number; title: string; description: string; content_md: string; created_at: number; published: number }>([slug]);

  if (!row || !row.published) return "<h1>Not found</h1>";

  const authors = await db.prepare(`
    SELECT prof.name, prof.image_url FROM post_authors pa
    JOIN profiles prof ON pa.profile_id = prof.id
    WHERE pa.post_id = ? ORDER BY prof.name
  `).all<{ name: string | null; image_url: string | null }>([row.id]);

  const date = new Date(row.created_at * 1000).toISOString().slice(0, 10);
  const authorHtml = renderAuthors(authors, 24);
  return `
<article>
  <h1>${htmlEscape(row.title)}</h1>
  <div>${htmlEscape(date)}${authorHtml ? ` &middot; ${authorHtml}` : ""}</div>
  <p><em>${htmlEscape(row.description)}</em></p>
  <hr />
  <div class="contents">${renderMarkdown(row.content_md)}</div>
</article>
<a href="/">Back</a>`;
}

// Auth pages
function renderLogin(): string {
  return `
<h1>Login</h1>
<p>Paste a private JWK or generate a new one in this browser.</p>
<textarea id="private-jwk" rows="6" cols="60" placeholder='{"kty":"EC","crv":"P-256",...}'></textarea>
<div>
  <button data-generate-key>Generate new key</button>
  <button data-login-key>Use this key</button>
</div>
<div id="login-message"></div>

<hr />
<h2>Debug</h2>
<button data-reset-db>Reset Local Database (OPFS)</button>
<div id="debug-message"></div>`;
}

function renderProfile(profile: { name?: string | null; image_url?: string | null }): string {
  return `
<h1>Profile</h1>
<form hx-post="/api/profile" hx-target="#profile-message">
  <div><label>Name <input name="name" value="${htmlEscape(profile.name ?? "")}" /></label></div>
  <div><label>Image URL <input name="image_url" value="${htmlEscape(profile.image_url ?? "")}" /></label></div>
  <button type="submit">Save</button>
</form>
<div id="profile-message"></div>`;
}

// Admin pages
async function renderAdmin(db: DB): Promise<string> {
  const settings = await getSettings(db);
  const posts = await db.prepare(`
    SELECT id, slug, title, published, created_at FROM posts ORDER BY created_at DESC
  `).all<{ id: number; slug: string; title: string; published: number; created_at: number }>();

  const rows = posts.map(p => `
<tr>
  <td>${p.id}</td>
  <td>${htmlEscape(p.slug)}</td>
  <td>${htmlEscape(p.title)}</td>
  <td>${p.published ? "published" : "draft"}</td>
  <td>${new Date(p.created_at * 1000).toISOString()}</td>
  <td><button hx-get="/admin/post?id=${p.id}" hx-target="#editor">Edit</button></td>
</tr>`).join("");

  return `
<h1>Admin</h1>
<p><a href="/file-editor">File Editor</a> &middot; <a href="/">View Blog</a></p>

<h2>Blog settings</h2>
<form hx-post="/api/admin/settings" hx-target="#messages">
  <div><label>Title <input name="blog_title" value="${htmlEscape(settings.title)}" /></label></div>
  <div><label>Description <input name="blog_description" value="${htmlEscape(settings.description)}" /></label></div>
  <button type="submit">Save</button>
</form>
<div id="messages"></div>

<h2>Posts</h2>
<table border="1" cellpadding="5" cellspacing="0">
  <thead><tr><th>ID</th><th>Slug</th><th>Title</th><th>Status</th><th>Created</th><th></th></tr></thead>
  <tbody>${rows || '<tr><td colspan="6">No posts yet</td></tr>'}</tbody>
</table>

<h2>New post</h2>
<button hx-get="/admin/post/new" hx-target="#editor">New</button>
<div id="editor"></div>`;
}

async function renderPostEditor(db: DB, id: number | null): Promise<string> {
  let post: { id: number; slug: string; title: string; description: string; content_md: string; published: number } | undefined;
  if (id != null) {
    post = await db.prepare(`SELECT id, slug, title, description, content_md, published FROM posts WHERE id = ?`).get([id]);
    if (!post) return "<p>Post not found.</p>";
  }

  return `
<form hx-post="/api/admin/post" hx-target="#editor">
  ${post ? `<input type="hidden" name="id" value="${post.id}" />` : ""}
  <div><label>Slug <input name="slug" value="${htmlEscape(post?.slug ?? "")}" required /></label></div>
  <div><label>Title <input name="title" value="${htmlEscape(post?.title ?? "")}" required /></label></div>
  <div><label>Description <input name="description" value="${htmlEscape(post?.description ?? "")}" /></label></div>
  <div><label>Published <input type="checkbox" name="published" value="1"${post?.published ? " checked" : ""} /></label></div>
  <div><label>Content</label></div>
  <div><textarea name="content_md" rows="12" cols="80" required>${htmlEscape(post?.content_md ?? "")}</textarea></div>
  <button type="submit">Save</button>
</form>`;
}

async function renderFileEditor(db: DB): Promise<string> {
  const files = await db.prepare("SELECT path, size, updated_at FROM static_files ORDER BY path").all<{
    path: string; size: number; updated_at: number;
  }>();

  const fileListHtml = files.map(f => {
    const date = new Date(f.updated_at * 1000).toISOString().slice(0, 16).replace('T', ' ');
    const sizeKb = (f.size / 1024).toFixed(1);
    return `
<div class="file-item" data-path="${htmlEscape(f.path)}">
  <div style="font-family: var(--font-mono); font-size: 0.9rem;">${htmlEscape(f.path)}</div>
  <div style="font-size: 0.75rem; color: var(--color-text-tertiary);">${sizeKb} KB &middot; ${date}</div>
</div>`;
  }).join('');

  return `
<h1>File Editor</h1>
<p>Edit static files stored in the database. Changes will sync to all clients.</p>

<div style="display: flex; gap: 1rem; margin-top: 1rem;">
  <div style="flex: 0 0 300px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); overflow-y: auto; max-height: 600px;">
    <div style="padding: 0.5rem; background: var(--color-surface); font-weight: 600; border-bottom: 1px solid var(--color-border); font-family: var(--font-sans);">Files</div>
    <div id="file-list">${fileListHtml || '<p style="padding: 1rem;">No files yet</p>'}</div>
  </div>

  <div style="flex: 1; border: 1px solid var(--color-border); border-radius: var(--radius-sm);">
    <div style="padding: 0.5rem; background: var(--color-surface); border-bottom: 1px solid var(--color-border); display: flex; justify-content: space-between; align-items: center;">
      <span id="current-file-path" style="font-family: var(--font-mono); font-size: 0.9rem;">No file selected</span>
      <div>
        <span id="save-message" style="margin-right: 0.5rem; font-size: 0.85rem; color: var(--color-text-tertiary);"></span>
        <button id="save-file-btn" disabled style="opacity: 0.5;">Save</button>
      </div>
    </div>
    <div id="monaco-container" style="width: 100%; height: 550px;"></div>
  </div>
</div>

<script src="/vendor/monaco-editor/vs/loader.js"></script>
<script>
  let editor = null;
  let currentFilePath = null;

  require.config({ paths: { vs: '/vendor/monaco-editor/vs' } });

  require(['vs/editor/editor.main'], function() {
    editor = monaco.editor.create(document.getElementById('monaco-container'), {
      value: '// Select a file from the left panel to edit',
      language: 'javascript',
      theme: 'vs-light',
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 14,
    });
  });

  document.getElementById('file-list').addEventListener('click', async function(e) {
    const fileItem = e.target.closest('.file-item');
    if (!fileItem) return;

    const path = fileItem.dataset.path;
    currentFilePath = path;

    document.getElementById('current-file-path').textContent = path;
    document.getElementById('save-file-btn').disabled = false;
    document.getElementById('save-file-btn').style.opacity = '1';

    document.querySelectorAll('.file-item').forEach(el => el.style.background = '');
    fileItem.style.background = 'var(--color-info)';

    const response = await fetch(path);
    const text = await response.text();

    let language = 'plaintext';
    if (path.endsWith('.js')) language = 'javascript';
    else if (path.endsWith('.css')) language = 'css';
    else if (path.endsWith('.json')) language = 'json';

    if (editor) {
      monaco.editor.setModelLanguage(editor.getModel(), language);
      editor.setValue(text);
    }
  });

  document.getElementById('save-file-btn').addEventListener('click', async function() {
    if (!currentFilePath || !editor) return;

    const saveBtn = this;
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving...';

    try {
      const content = editor.getValue();
      const encoder = new TextEncoder();
      const contentBytes = encoder.encode(content);

      const hashBuffer = await crypto.subtle.digest("SHA-256", contentBytes);
      const hash = Array.from(new Uint8Array(hashBuffer))
        .map(b => b.toString(16).padStart(2, "0")).join("");

      const response = await fetch("/api/file", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          path: currentFilePath,
          content: Array.from(contentBytes),
          size: contentBytes.length,
          hash: hash,
        })
      });

      const saveMessage = document.getElementById('save-message');

      if (response.ok) {
        saveBtn.textContent = 'Saved!';
        saveMessage.textContent = 'File saved and will sync to all clients';
        saveMessage.style.color = 'var(--color-success)';
        setTimeout(() => {
          saveBtn.textContent = 'Save';
          saveBtn.disabled = false;
          saveMessage.textContent = '';
        }, 3000);
      } else {
        const error = await response.json();
        saveMessage.textContent = 'Error: ' + (error.error || 'Unknown error');
        saveMessage.style.color = 'var(--color-warning)';
        saveBtn.textContent = 'Save';
        saveBtn.disabled = false;
      }
    } catch (error) {
      const saveMessage = document.getElementById('save-message');
      saveMessage.textContent = 'Error: ' + error.message;
      saveMessage.style.color = 'var(--color-warning)';
      saveBtn.textContent = 'Save';
      saveBtn.disabled = false;
    }
  });
</script>`;
}
