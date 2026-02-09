function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function layout(title, body) {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="/style.css">
  <script src="/app.js" type="module"></script>
</head>
<body>
  <header>
    <h1><a href="/">Blog</a></h1>
    <nav><a href="/posts/new">New Post</a></nav>
  </header>
  <main>${body}</main>
</body>
</html>`;
}

function renderIndex(posts) {
  let body;
  if (posts.length === 0) {
    body = `<p>No posts yet. <a href="/posts/new">Create one!</a></p>`;
  } else {
    body = posts.map(post => `
      <div class="post-item">
        <h3><a href="/posts/${escapeHtml(post.slug)}">${escapeHtml(post.title)}</a></h3>
        <p>${escapeHtml(post.content_md.substring(0, 150))}${post.content_md.length > 150 ? "..." : ""}</p>
      </div>
    `).join("");
  }
  return layout("Blog", body);
}

function renderPost(post) {
  if (!post) {
    return { html: layout("Not Found", "<p>Post not found</p>"), status: 404 };
  }
  const body = `
    <article>
      <h2>${escapeHtml(post.title)}</h2>
      <div class="content">${escapeHtml(post.content_md)}</div>
    </article>
  `;
  return { html: layout(post.title, body), status: 200 };
}

function renderNewPostForm() {
  const body = `
    <h2>New Post</h2>
    <form method="POST" action="/posts">
      <label>Title<input type="text" name="title" required></label>
      <label>Slug<input type="text" name="slug" required></label>
      <label>Content<textarea name="content" rows="10" required></textarea></label>
      <button type="submit">Create</button>
    </form>
  `;
  return layout("New Post", body);
}

const render = { escapeHtml, layout, renderIndex, renderPost, renderNewPostForm };

if (typeof globalThis !== "undefined") {
  globalThis.render = render;
}

if (typeof self !== "undefined" && typeof self.importScripts === "function") {
  self.render = render;
}
