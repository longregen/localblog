export interface MarkdownIt {
  (): { render(md: string): string };
}

export type DB = {
  prepare(sql: string): {
    get<T = unknown>(params?: unknown[]): Promise<T | undefined>;
    all<T = unknown>(params?: unknown[]): Promise<T[]>;
  };
};

export interface UserProfile {
  name: string | null;
  image_url: string | null;
  is_admin: boolean;
}

export type WorkerMessage =
  | { type: 'DB_QUERY'; id: string; sql: string; params?: unknown[] }
  | { type: 'DB_QUERY_RESULT'; id: string; rows?: unknown[]; error?: string }
  | { type: 'DB_READY' }
  | { type: 'RESET_DB' }
  | { type: 'PING_READY' }
  | { type: 'RENDER_PAGE'; id: string; pathname: string; searchParams: string; isFragment: boolean }
  | { type: 'RENDER_RESULT'; id: string; html?: string; error?: string }
  | { type: 'API_CALL'; id: string; path: string; method: string; body: string; pubkey_jwk?: string }
  | { type: 'API_RESULT'; id: string; status: number; body: string; contentType: string; error?: string };

export interface RenderRequest {
  type: 'RENDER_REQUEST';
  id: string;
  pathname: string;
  searchParams: string;
  isFragment: boolean;
}

export interface ApiWorkerRequest {
  type: 'API_WORKER_REQUEST';
  id: string;
  path: string;
  method: string;
  body: string;
  pubkey_jwk?: string;
}

export type ServiceWorkerMessage = RenderRequest | ApiWorkerRequest;
