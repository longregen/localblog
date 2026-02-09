import { CORS_HEADERS } from "./env.ts";

export function now(): number {
  return Math.floor(Date.now() / 1000);
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

export function html(content: string, status = 200): Response {
  return new Response(content, {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "text/html" },
  });
}

