import fs from "node:fs";
import path from "node:path";

const MINIMAL_DIR = path.join(__dirname, "..", "..");
const PID_FILE = path.join(MINIMAL_DIR, ".test-server.pid");

export default function globalTeardown() {
  if (fs.existsSync(PID_FILE)) {
    const pid = parseInt(fs.readFileSync(PID_FILE, "utf-8"), 10);
    try { process.kill(pid, "SIGTERM"); } catch {}
    fs.unlinkSync(PID_FILE);
  }
}
