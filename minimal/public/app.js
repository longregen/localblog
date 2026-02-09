import { initDb } from "/db.js";

if ("serviceWorker" in navigator) {
  const logError = (err) => console.error("[App] SW registration failed:", err);
  const register = () => navigator.serviceWorker.register(
    "/sw.js", { type: "module" }
  ).catch(logError);
  if (navigator.onLine) {
    register();
  } else {
    window.addEventListener("online", register, { once: true });
  }
}
await initDb();
