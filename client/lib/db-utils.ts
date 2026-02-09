import { getPrivateKey } from './state-store.ts';
import { canonicalPublicJwkString } from '../../shared/signing.ts';
import { sendDBQuery } from '../../shared/worker-rpc.ts';
import { DB_QUERY_TIMEOUT_MS } from '../../shared/constants.ts';
import type { UserProfile } from '../../shared/types.ts';

let dbWorker: SharedWorker | null = null;

export function getDbWorker(): SharedWorker {
  if (!dbWorker) {
    dbWorker = new SharedWorker('/db-worker.js');
    dbWorker.port.start();
  }
  return dbWorker;
}

export function resetDb(): void {
  const worker = getDbWorker();
  worker.port.postMessage({ type: 'RESET_DB' });
}

export async function getUserProfile(): Promise<UserProfile | null> {
  const privateKey = await getPrivateKey();
  if (!privateKey) return null;

  const pubkeyStr = canonicalPublicJwkString(privateKey);

  try {
    const rows = await sendDBQuery<{ name: string | null; image_url: string | null; is_admin: number }>(
      getDbWorker(),
      "SELECT name, image_url, is_admin FROM profiles WHERE pubkey_jwk = ?",
      [pubkeyStr],
      DB_QUERY_TIMEOUT_MS
    );

    if (rows.length > 0) {
      return {
        name: rows[0].name,
        image_url: rows[0].image_url,
        is_admin: rows[0].is_admin === 1,
      };
    }
  } catch {
    return null;
  }

  return null;
}
