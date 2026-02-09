import { now } from '../shared/time.ts';

export interface ApiContext {
  db: {
    exec(sql: string, options: { bind: any[]; returnValue?: string }): any[];
  };
  pubkey_jwk: string | null;
  addPendingOp?: (sql: string, params: any[]) => void;
}

export interface ApiResult {
  status: number;
  body: string;
  contentType: string;
}

export async function handleApiRequest(
  path: string,
  method: string,
  body: string,
  ctx: ApiContext
): Promise<ApiResult> {
  // Handle file API separately (supports PUT and GET)
  if (path === '/api/file') {
    if (method === 'PUT') return handleFilePut(body, ctx);
    if (method === 'GET') return handleFileGet(body, ctx);
    return { status: 405, body: 'Method not allowed', contentType: 'text/plain' };
  }

  if (method !== 'POST') {
    return { status: 405, body: 'Method not allowed', contentType: 'text/plain' };
  }

  const params = new URLSearchParams(body);

  switch (path) {
    case '/api/admin/settings':
      return handleSettings(params, ctx);
    case '/api/admin/post':
      return handlePost(params, ctx);
    case '/api/profile':
      return handleProfile(params, ctx);
    default:
      return { status: 404, body: 'Not found', contentType: 'text/plain' };
  }
}

function execSql(ctx: ApiContext, sql: string, params: any[]) {
  ctx.db.exec(sql, { bind: params });
  ctx.addPendingOp?.(sql, params);
}

const ok = (body: string): ApiResult => ({ status: 200, body, contentType: 'text/html' });
const err = (status: number, msg: string): ApiResult => ({ status, body: `<p>Error: ${msg}</p>`, contentType: 'text/html' });

// POST /api/admin/settings
function handleSettings(params: URLSearchParams, ctx: ApiContext): ApiResult {
  const timestamp = now();
  const blogTitle = params.get('blog_title') || '';
  const blogDescription = params.get('blog_description') || '';

  execSql(ctx, "UPDATE settings SET value = ?, updated_at = ? WHERE key = 'blog_title'", [blogTitle, timestamp]);
  execSql(ctx, "UPDATE settings SET value = ?, updated_at = ? WHERE key = 'blog_description'", [blogDescription, timestamp]);

  return ok('<p>Settings saved.</p>');
}

// POST /api/admin/post
function handlePost(params: URLSearchParams, ctx: ApiContext): ApiResult {
  if (!ctx.pubkey_jwk) return err(401, 'Not logged in');

  const timestamp = now();
  const id = params.get('id');
  const slug = params.get('slug') || '';
  const title = params.get('title') || '';
  const description = params.get('description') || '';
  const content_md = params.get('content_md') || '';
  const published = params.get('published') ? 1 : 0;

  if (id) {
    execSql(ctx,
      'UPDATE posts SET slug = ?, title = ?, description = ?, content_md = ?, published = ?, updated_at = ? WHERE id = ?',
      [slug, title, description, content_md, published, timestamp, Number(id)]
    );
    return ok('<p>Post updated.</p>');
  }

  execSql(ctx,
    'INSERT INTO posts (slug, title, description, content_md, published, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [slug, title, description, content_md, published, timestamp, timestamp]
  );

  // Link post to author
  const rows = ctx.db.exec('SELECT id FROM profiles WHERE pubkey_jwk = ?', { bind: [ctx.pubkey_jwk], returnValue: 'resultRows' });
  if (rows.length > 0) {
    execSql(ctx,
      'INSERT INTO post_authors (post_id, profile_id, updated_at) SELECT last_insert_rowid(), ?, ?',
      [rows[0][0], timestamp]
    );
  }

  return ok('<p>Post created.</p>');
}

// POST /api/profile
function handleProfile(params: URLSearchParams, ctx: ApiContext): ApiResult {
  if (!ctx.pubkey_jwk) return err(401, 'Not logged in');

  const timestamp = now();
  const name = params.get('name') || '';
  const image_url = params.get('image_url') || '';

  const rows = ctx.db.exec('SELECT id FROM profiles WHERE pubkey_jwk = ?', { bind: [ctx.pubkey_jwk], returnValue: 'resultRows' });

  if (rows.length > 0) {
    execSql(ctx,
      'UPDATE profiles SET name = ?, image_url = ?, updated_at = ? WHERE pubkey_jwk = ?',
      [name, image_url, timestamp, ctx.pubkey_jwk]
    );
  } else {
    execSql(ctx,
      'INSERT INTO profiles (pubkey_jwk, name, image_url, is_admin, updated_at) VALUES (?, ?, ?, 0, ?)',
      [ctx.pubkey_jwk, name, image_url, timestamp]
    );
  }

  return ok('<p>Profile saved.</p>');
}

// PUT /api/file - Upload/update a static file
function handleFilePut(body: string, ctx: ApiContext): ApiResult {
  if (!ctx.pubkey_jwk) return err(401, 'Not logged in');

  const rows = ctx.db.exec(
    'SELECT is_admin FROM profiles WHERE pubkey_jwk = ?',
    { bind: [ctx.pubkey_jwk] }
  );
  if (rows.length === 0 || !rows[0].is_admin) {
    return err(403, 'Admin access required');
  }

  let data: { path: string; content: number[]; size: number; hash: string };
  try {
    data = JSON.parse(body);
  } catch {
    return err(400, 'Invalid JSON body');
  }

  if (!data.path || !data.content || !data.hash) {
    return err(400, 'Missing required fields: path, content, hash');
  }

  const contentStr = String.fromCharCode(...data.content);
  const timestamp = now();

  execSql(ctx,
    `INSERT OR REPLACE INTO static_files (path, content, size, hash, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
    [data.path, contentStr, data.size, data.hash, timestamp]
  );

  return { status: 200, body: JSON.stringify({ success: true }), contentType: 'application/json' };
}

// GET /api/file - Retrieve a static file (body contains path as query param format)
function handleFileGet(body: string, ctx: ApiContext): ApiResult {
  const params = new URLSearchParams(body);
  const path = params.get('path');

  if (!path) {
    return err(400, 'Missing path parameter');
  }

  const rows = ctx.db.exec(
    'SELECT content FROM static_files WHERE path = ?',
    { bind: [path] }
  );

  if (rows.length === 0) {
    return { status: 404, body: 'File not found', contentType: 'text/plain' };
  }

  return { status: 200, body: rows[0].content, contentType: 'text/plain' };
}
