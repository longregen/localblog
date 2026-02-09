export function sendToWorker(
  worker: SharedWorker,
  request: Record<string, unknown> & { type: string },
  responseType: string,
  timeoutMs: number
): Promise<Record<string, unknown>> {
  const id = Math.random().toString(36).slice(2);

  return new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      worker.port.removeEventListener('message', listener);
      reject(new Error('Worker timeout'));
    }, timeoutMs);

    const listener = (event: MessageEvent) => {
      const msg = event.data;
      if (msg.type === responseType && msg.id === id) {
        worker.port.removeEventListener('message', listener);
        clearTimeout(timeoutId);
        msg.error ? reject(new Error(msg.error)) : resolve(msg);
      }
    };

    worker.port.addEventListener('message', listener);
    worker.port.postMessage({ ...request, id });
  });
}

export async function sendDBQuery<T = Record<string, unknown>>(
  worker: SharedWorker,
  sql: string,
  params: unknown[],
  timeoutMs: number
): Promise<T[]> {
  const response = await sendToWorker(
    worker,
    { type: 'DB_QUERY', sql, params },
    'DB_QUERY_RESULT',
    timeoutMs
  );
  return (response.rows as T[]) || [];
}
