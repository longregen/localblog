let worker = null;
let readyPromise = null;

export function initDb() {
  if (readyPromise) return readyPromise;
  worker = new Worker("/worker.js?sqlite3.dir=vendor");
  readyPromise = new Promise((resolve, reject) => {
    worker.onmessage = (e) => {
      if (e.data.type === "ready") resolve();
      else if (e.data.type === "error") reject(new Error(e.data.error));
    };
  });
  return readyPromise;
}

export async function query(sql, params = []) {
  await initDb();
  const { port1, port2 } = new MessageChannel();

  return new Promise((resolve, reject) => {
    port1.onmessage = (e) => {
      port1.close();
      e.data.error ? reject(new Error(e.data.error)) : resolve(e.data.results);
    };
    worker.postMessage({ type: "db-query", sql, params }, [port2]);
  });
}

export const exec = query;
