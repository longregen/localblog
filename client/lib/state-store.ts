const DB_NAME = "blog-state";
const DB_VERSION = 1;
const AUTH_STORE = "auth";
const PRIVATE_KEY_KEY = "privateKey";

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(AUTH_STORE)) {
        db.createObjectStore(AUTH_STORE);
      }
    };
  });
}

async function performStoreOperation<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([AUTH_STORE], mode);
    const store = transaction.objectStore(AUTH_STORE);
    const request = operation(store);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function savePrivateKey(jwk: JsonWebKey): Promise<IDBValidKey> {
  return performStoreOperation("readwrite", store => store.put(jwk, PRIVATE_KEY_KEY));
}

export async function getPrivateKey(): Promise<JsonWebKey | null> {
  const result = await performStoreOperation("readonly", store => store.get(PRIVATE_KEY_KEY));
  return result || null;
}

export function removePrivateKey(): Promise<undefined> {
  return performStoreOperation("readwrite", store => store.delete(PRIVATE_KEY_KEY));
}
