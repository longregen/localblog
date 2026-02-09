import { initAuthWidget, setupAuthClickHandlers } from './lib/auth.ts';
import { WORKER_TIMEOUT_MS } from '../shared/constants.ts';
import { sendToWorker } from '../shared/worker-rpc.ts';
import { getDbWorker } from './lib/db-utils.ts';
import type { RenderRequest, ApiWorkerRequest, ServiceWorkerMessage } from '../shared/types.ts';

function waitForDbReady(): Promise<void> {
  return new Promise((resolve) => {
    const worker = getDbWorker();
    const listener = (event: MessageEvent) => {
      if (event.data.type === 'DB_READY') {
        worker.port.removeEventListener('message', listener);
        resolve();
      }
    };
    worker.port.addEventListener('message', listener);
    worker.port.postMessage({ type: 'PING_READY' });
  });
}

async function bootstrap() {
  if (!("serviceWorker" in navigator)) {
    console.warn("[Client] Service workers not supported");
    return;
  }

  try {
    await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;

    navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessage);

    await waitForDbReady();
    await initAuthWidget();
    setupAuthClickHandlers();
  } catch (error) {
    console.error("[Client] Bootstrap error:", error);
  }
}

function handleServiceWorkerMessage(event: MessageEvent<ServiceWorkerMessage>) {
  const msg = event.data;

  if (msg.type === 'RENDER_REQUEST') {
    handleRenderRequest(msg, event.ports[0]);
  } else if (msg.type === 'API_WORKER_REQUEST') {
    handleApiRequest(msg, event.ports[0]);
  }
}

async function handleRenderRequest(msg: RenderRequest, port: MessagePort | undefined) {
  if (!port) return;

  try {
    const result = await sendToWorker(
      getDbWorker(),
      { type: 'RENDER_PAGE', pathname: msg.pathname, searchParams: msg.searchParams, isFragment: msg.isFragment },
      'RENDER_RESULT',
      WORKER_TIMEOUT_MS
    );

    port.postMessage({
      type: 'RENDER_RESPONSE',
      id: msg.id,
      html: result.html,
      error: result.error
    });
  } catch (error) {
    port.postMessage({
      type: 'RENDER_RESPONSE',
      id: msg.id,
      error: (error as Error).message
    });
  }
}

async function handleApiRequest(msg: ApiWorkerRequest, port: MessagePort | undefined) {
  if (!port) return;

  try {
    const result = await sendToWorker(
      getDbWorker(),
      { type: 'API_CALL', path: msg.path, method: msg.method, body: msg.body, pubkey_jwk: msg.pubkey_jwk },
      'API_RESULT',
      WORKER_TIMEOUT_MS
    );

    port.postMessage({
      type: 'API_WORKER_RESPONSE',
      id: msg.id,
      status: result.status,
      body: result.body,
      contentType: result.contentType,
      error: result.error
    });
  } catch (error) {
    port.postMessage({
      type: 'API_WORKER_RESPONSE',
      id: msg.id,
      status: 500,
      body: `Error: ${(error as Error).message}`,
      contentType: 'text/plain'
    });
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootstrap);
} else {
  bootstrap();
}
