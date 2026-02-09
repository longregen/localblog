import { test, expect } from "@playwright/test";

test.describe.serial("Service worker", () => {
  test("SW registers and activates", async ({ page }) => {
    await page.goto("/");
    const swState = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      const sw = reg.active!;
      if (sw.state === "activated") return "activated";
      return new Promise<string>((resolve) => {
        sw.addEventListener("statechange", () => {
          if (sw.state === "activated") resolve("activated");
        });
      });
    });
    expect(swState).toBe("activated");
  });

  test("static assets cached", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      const sw = reg.active!;
      if (sw.state !== "activated") {
        await new Promise<void>((resolve) => {
          sw.addEventListener("statechange", () => {
            if (sw.state === "activated") resolve();
          });
        });
      }
    });

    const cachedUrls: string[] = await page.evaluate(async () => {
      const cache = await caches.open("blog-v7");
      const keys = await cache.keys();
      return keys.map((r) => new URL(r.url).pathname);
    });

    expect(cachedUrls).toContain("/style.css");
    expect(cachedUrls).toContain("/app.js");
    expect(cachedUrls).toContain("/db.js");
    expect(cachedUrls).toContain("/render.js");
    expect(cachedUrls).toContain("/worker.js");
  });

  test("offline mode serves content", async ({ context, page }) => {
    const syncMsg = page.waitForEvent("console", {
      predicate: (msg) => msg.text().includes("[Worker] Sync complete"),
      timeout: 15_000,
    });
    await page.goto("/");
    await syncMsg;

    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      const sw = reg.active!;
      if (sw.state !== "activated") {
        await new Promise<void>((resolve) => {
          sw.addEventListener("statechange", () => {
            if (sw.state === "activated") resolve();
          });
        });
      }
    });

    await context.setOffline(true);

    await page.goto("/");
    await page.waitForLoadState("domcontentloaded");
    await expect(page.locator("header h1")).toHaveText("Blog");
    await expect(page.locator("main")).toContainText("Hello World");

    await context.setOffline(false);
  });
});
