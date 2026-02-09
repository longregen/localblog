import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import net from "node:net";

const MINIMAL_DIR = path.join(__dirname, "..", "..");
const DB_PATH = path.join(MINIMAL_DIR, "test-blog.db");
const PID_FILE = path.join(MINIMAL_DIR, ".test-server.pid");
const PORT = 3001;

function isPortOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    sock.once("connect", () => { sock.destroy(); resolve(true); });
    sock.once("error", () => resolve(false));
    sock.connect(port, "127.0.0.1");
  });
}

async function waitForServer(port: number, maxWait = 10_000): Promise<void> {
  const start = Date.now();
  let delay = 100;
  while (Date.now() - start < maxWait) {
    if (await isPortOpen(port)) return;
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(delay * 2, 1000);
  }
  throw new Error(`Server did not start on port ${port} within ${maxWait}ms`);
}

export default async function globalSetup() {
  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    const p = `${DB_PATH}${suffix}`;
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }

  if (fs.existsSync(PID_FILE)) {
    const oldPid = parseInt(fs.readFileSync(PID_FILE, "utf-8"), 10);
    try { process.kill(oldPid, "SIGTERM"); } catch {}
  }

  const server = spawn("deno", ["run", "--allow-all", "server.ts"], {
    cwd: MINIMAL_DIR,
    env: { ...process.env, PORT: String(PORT), DB_PATH },
    stdio: "ignore",
    detached: true,
  });
  server.unref();
  fs.writeFileSync(PID_FILE, String(server.pid));

  await waitForServer(PORT);
}
