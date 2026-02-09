export interface SignedRequestParts {
  domain: string;
  path: string;
  method: string;
  date: string;
  nonce: string;
  body: string;
}

export function canonicalString(p: SignedRequestParts): string {
  return [
    p.domain,
    p.path,
    p.method.toUpperCase(),
    p.date,
    p.nonce,
    p.body,
  ].join("\n");
}

export async function generateKeyPair(): Promise<{ privateKey: JsonWebKey; publicKey: JsonWebKey }> {
  const keyPair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  );

  const privateKey = await crypto.subtle.exportKey("jwk", keyPair.privateKey);
  const publicKey = await crypto.subtle.exportKey("jwk", keyPair.publicKey);

  return { privateKey, publicKey };
}

export function normalizePublicJwk(jwk: JsonWebKey): JsonWebKey {
  return {
    crv: jwk.crv,
    kty: jwk.kty,
    x: jwk.x,
    y: jwk.y,
  };
}

export function canonicalPublicJwkString(jwk: JsonWebKey): string {
  return JSON.stringify(normalizePublicJwk(jwk));
}

export async function importPrivateKeyFromJwk(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign"],
  );
}

export async function importPublicKeyFromJwk(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["verify"],
  );
}

export async function signCanonical(jwkPrivate: JsonWebKey, canonical: string): Promise<string> {
  const key = await importPrivateKeyFromJwk(jwkPrivate);
  const data = new TextEncoder().encode(canonical);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, data);
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}

export async function verifyCanonical(
  jwkPublic: JsonWebKey,
  canonical: string,
  signatureB64: string,
): Promise<boolean> {
  const key = await importPublicKeyFromJwk(jwkPublic);
  const data = new TextEncoder().encode(canonical);
  const sigBytes = Uint8Array.from(atob(signatureB64), c => c.charCodeAt(0));
  return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, sigBytes, data);
}

export function randomNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export async function createSignedHeaders(
  privateKey: JsonWebKey,
  url: URL,
  method: string,
  body: string
): Promise<{ "X-Date": string; "X-Nonce": string; "X-Signature": string }> {
  const date = new Date().toISOString();
  const nonce = randomNonce();
  const signature = await signCanonical(privateKey, canonicalString({
    domain: url.host,
    path: url.pathname,
    method,
    date,
    nonce,
    body,
  }));
  return { "X-Date": date, "X-Nonce": nonce, "X-Signature": signature };
}
