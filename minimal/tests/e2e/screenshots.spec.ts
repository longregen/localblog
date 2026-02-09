import { test, expect } from "@playwright/test";

test.describe.serial("Visual screenshots", () => {
  test.use({ serviceWorkers: "block" });
  test("empty index page", async ({ page }) => {
    await page.goto("/");
    await page.screenshot({ path: "/tmp/e2e-01-empty-index.png", fullPage: true });
  });

  test("new post form", async ({ page }) => {
    await page.goto("/posts/new");
    await page.screenshot({ path: "/tmp/e2e-02-new-post-form.png", fullPage: true });
  });

  test("filled form before submit", async ({ page }) => {
    await page.goto("/posts/new");
    await page.fill("input[name='title']", "Screenshot Test");
    await page.fill("input[name='slug']", "screenshot-test");
    await page.fill("textarea[name='content']", "This post was created during E2E screenshots.");
    await page.screenshot({ path: "/tmp/e2e-03-filled-form.png", fullPage: true });
  });

  test("post page after creation", async ({ page }) => {
    await page.goto("/posts/new");
    await page.fill("input[name='title']", "Screenshot Test");
    await page.fill("input[name='slug']", "screenshot-test");
    await page.fill("textarea[name='content']", "This post was created during E2E screenshots.");
    await page.click("button[type='submit']");
    await page.waitForURL("**/posts/screenshot-test");
    await page.screenshot({ path: "/tmp/e2e-04-post-page.png", fullPage: true });
  });

  test("index with post", async ({ page }) => {
    await page.goto("/");
    await page.screenshot({ path: "/tmp/e2e-05-index-with-post.png", fullPage: true });
  });

  test("404 page", async ({ page }) => {
    await page.goto("/posts/nonexistent");
    await page.screenshot({ path: "/tmp/e2e-06-404.png", fullPage: true });
  });
});

test.describe.serial("Client-side screenshots", () => {
  test("page with worker + SW active", async ({ page }) => {
    const syncMsg = page.waitForEvent("console", {
      predicate: (msg) => msg.text().includes("[Worker] Sync complete"),
      timeout: 15_000,
    });
    await page.goto("/");
    await syncMsg;
    await page.screenshot({ path: "/tmp/e2e-07-with-worker.png", fullPage: true });
  });

  test("offline index via SW", async ({ context, page }) => {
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
    // Give SW streaming response time to finish
    await page.waitForFunction(() => document.querySelector("main")?.textContent?.trim().length > 0, null, { timeout: 5000 }).catch(() => {});
    await page.screenshot({ path: "/tmp/e2e-08-offline-index.png", fullPage: true });
    await context.setOffline(false);
  });
});
