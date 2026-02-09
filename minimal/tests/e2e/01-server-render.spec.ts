import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test.describe.serial("Server-side rendering", () => {
  test("index page loads", async ({ page }) => {
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    await expect(page.locator("header h1")).toHaveText("Blog");
    await expect(page.locator("main")).toContainText("No posts yet");
  });

  test("new post form renders", async ({ page }) => {
    await page.goto("/posts/new");
    await expect(page.locator("input[name='title']")).toBeVisible();
    await expect(page.locator("input[name='slug']")).toBeVisible();
    await expect(page.locator("textarea[name='content']")).toBeVisible();
    await expect(page.locator("button[type='submit']")).toBeVisible();
  });

  test("create post via form", async ({ page }) => {
    await page.goto("/posts/new");
    await page.fill("input[name='title']", "Hello World");
    await page.fill("input[name='slug']", "hello-world");
    await page.fill("textarea[name='content']", "This is my first blog post.");
    await page.click("button[type='submit']");
    await page.waitForURL("**/posts/hello-world");
    await expect(page.locator("main")).toContainText("Hello World");
    await expect(page.locator("main")).toContainText("This is my first blog post.");
  });

  test("post appears on index", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("a[href='/posts/hello-world']")).toBeVisible();
    await expect(page.locator("main")).toContainText("Hello World");
  });

  test("nonexistent post returns 404", async ({ page }) => {
    const response = await page.goto("/posts/nonexistent");
    expect(response?.status()).toBe(404);
    await expect(page.locator("main")).toContainText("Post not found");
  });

  test("COOP/COEP headers present", async ({ request }) => {
    const response = await request.get("/");
    expect(response.headers()["cross-origin-opener-policy"]).toBe("same-origin");
    expect(response.headers()["cross-origin-embedder-policy"]).toBe("require-corp");
  });

  test("sync API shape", async ({ request }) => {
    const response = await request.get("/api/sync?since=0");
    expect(response.ok()).toBe(true);
    const data = await response.json();
    expect(data).toHaveProperty("settings");
    expect(data).toHaveProperty("posts");
    expect(data).toHaveProperty("profiles");
    expect(data).toHaveProperty("post_authors");
    expect(data).toHaveProperty("static_files");
    expect(data).toHaveProperty("now");
    expect(Array.isArray(data.posts)).toBe(true);
    expect(data.posts.length).toBeGreaterThan(0);
  });
});
