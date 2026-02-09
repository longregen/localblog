import { generateKeyPair, canonicalPublicJwkString, normalizePublicJwk } from '../../shared/signing.ts';
import { getPrivateKey, savePrivateKey, removePrivateKey } from './state-store.ts';
import { getUserProfile, getDbWorker, resetDb } from './db-utils.ts';
import { sendDBQuery } from '../../shared/worker-rpc.ts';
import { DB_QUERY_TIMEOUT_MS } from '../../shared/constants.ts';

async function logout() {
  await removePrivateKey();
  window.location.href = "/";
}

async function ensureProfileExists(privateKey: JsonWebKey): Promise<void> {
  const pubkeyStr = canonicalPublicJwkString(privateKey);
  const rows = await sendDBQuery<{ id: number }>(
    getDbWorker(),
    "SELECT id FROM profiles WHERE pubkey_jwk = ?",
    [pubkeyStr],
    DB_QUERY_TIMEOUT_MS
  );

  if (rows.length === 0) {
    throw new Error("Profile does not exist in database");
  }
}

export async function initAuthWidget() {
  const headerNav = document.getElementById("header-nav");
  if (!headerNav) return;

  const priv = await getPrivateKey();
  if (!priv) {
    headerNav.innerHTML = `<a href="/login">Login</a>`;
    return;
  }

  const profile = await getUserProfile();
  if (!profile) {
    headerNav.innerHTML = `<a href="/login">Login</a>`;
    return;
  }

  const isAdmin = profile.is_admin;

  if (isAdmin) {
    headerNav.innerHTML = `
      <a href="/">Posts</a> |
      <a href="/profile">Profile</a> |
      <a href="/admin">Settings</a> |
      <a href="/file-editor">Editor</a> |
      <a href="#" data-logout>Logout</a>
    `;
  } else {
    headerNav.innerHTML = `
      <a href="/profile">Profile</a> |
      <a href="#" data-logout>Logout</a>
    `;
  }

  const logoutBtn = headerNav.querySelector("[data-logout]");
  logoutBtn?.addEventListener("click", (e) => {
    e.preventDefault();
    logout();
  });
}

export const setupAuthClickHandlers = () => {
  document.addEventListener("click", async (e) => {
    const target = e.target as HTMLElement;
  
    if (target.matches("[data-generate-key]")) {
      e.preventDefault();
      const textarea = document.getElementById("private-jwk") as HTMLTextAreaElement;
      const messageDiv = document.getElementById("login-message") as HTMLDivElement;
  
      try {
        const { privateKey, publicKey } = await generateKeyPair();
        textarea.value = JSON.stringify(privateKey, null, 2);
        messageDiv.innerHTML = `<p>Public key: <code>${publicKey.x!.substring(0, 20)}...</code></p>`;
      } catch (error) {
        messageDiv.textContent = "Error: " + (error as Error).message;
      }
    }
  
    if (target.matches("[data-login-key]")) {
      e.preventDefault();
      const textarea = document.getElementById("private-jwk") as HTMLTextAreaElement;
      const messageDiv = document.getElementById("login-message") as HTMLDivElement;
  
      try {
        const jwk = JSON.parse(textarea.value) as JsonWebKey;
        if (jwk.kty !== "EC" || !jwk.d) {
          throw new Error("Invalid private key format");
        }
  
        const publicKey = normalizePublicJwk(jwk);
        messageDiv.innerHTML = `
          <p>Saving key...</p>
          <p>Public key: <code>${publicKey.x!.substring(0, 20)}...</code></p>
        `;
  
        await savePrivateKey(jwk);

        messageDiv.innerHTML += `<p>Checking profile...</p>`;
        try {
          await ensureProfileExists(jwk);
          window.location.href = "/";
        } catch (error) {
          messageDiv.innerHTML += `<p>Error: ${(error as Error).message}</p>`;
        }
      } catch (error) {
        messageDiv.textContent = "Error: " + (error as Error).message;
      }
    }
  
    if (target.matches("[data-reset-db]")) {
      e.preventDefault();
      const debugMessage = document.getElementById("debug-message") as HTMLDivElement;

      if (!confirm("This will delete your local database and reload the page. Continue?")) {
        return;
      }

      debugMessage.textContent = "Deleting local database...";
      resetDb();

      setTimeout(() => {
        debugMessage.textContent = "Database reset initiated. Reloading...";
        setTimeout(() => window.location.reload(), 1000);
      }, 500);
    }
  });

}
