import { test, expect } from "@playwright/test";

test.describe.serial("OPFS database + sync", () => {
  test("worker initializes", async ({ page }) => {
    const readyMsg = page.waitForEvent("console", {
      predicate: (msg) => msg.text().includes("[Worker] Ready"),
      timeout: 15_000,
    });
    await page.goto("/");
    await readyMsg;
  });

  test("OPFS DB has correct schema", async ({ page }) => {
    const readyMsg = page.waitForEvent("console", {
      predicate: (msg) => msg.text().includes("[Worker] Ready"),
      timeout: 15_000,
    });
    await page.goto("/");
    await readyMsg;

    const tables: { name: string }[] = await page.evaluate(async () => {
      const m = await import("/db.js");
      return m.query(
        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
      );
    });

    const names = tables.map((t) => t.name);
    expect(names).toContain("posts");
    expect(names).toContain("settings");
    expect(names).toContain("profiles");
    expect(names).toContain("post_authors");
    expect(names).toContain("meta");
    expect(names).toContain("static_files");
  });

  test("meta table initialized with last_synced_at", async ({ page }) => {
    const syncMsg = page.waitForEvent("console", {
      predicate: (msg) => msg.text().includes("[Worker] Sync complete"),
      timeout: 15_000,
    });
    await page.goto("/");
    await syncMsg;

    const rows: { value: string }[] = await page.evaluate(async () => {
      const m = await import("/db.js");
      return m.query(
        "SELECT value FROM meta WHERE key = 'last_synced_at'"
      );
    });

    expect(rows.length).toBe(1);
    expect(Number(rows[0].value)).toBeGreaterThan(0);
  });

  test("synced posts appear in OPFS", async ({ page }) => {
    const syncMsg = page.waitForEvent("console", {
      predicate: (msg) => msg.text().includes("[Worker] Sync complete"),
      timeout: 15_000,
    });
    await page.goto("/");
    await syncMsg;

    const posts: { slug: string; title: string }[] = await page.evaluate(
      async () => {
        const m = await import("/db.js");
        return m.query("SELECT slug, title FROM posts");
      }
    );

    expect(posts.length).toBeGreaterThan(0);
    const slugs = posts.map((p) => p.slug);
    expect(slugs).toContain("hello-world");
  });

  test("all sync tables populated", async ({ page }) => {
    const syncMsg = page.waitForEvent("console", {
      predicate: (msg) => msg.text().includes("[Worker] Sync complete"),
      timeout: 15_000,
    });
    await page.goto("/");
    await syncMsg;

    const counts: Record<string, number> = await page.evaluate(async () => {
      const m = await import("/db.js");
      const q = async (sql: string) => {
        const rows: { cnt: number }[] = await m.query(sql);
        return rows[0].cnt;
      };
      return {
        posts: await q("SELECT COUNT(*) as cnt FROM posts"),
        meta: await q("SELECT COUNT(*) as cnt FROM meta"),
      };
    });

    expect(counts.posts).toBeGreaterThan(0);
    expect(counts.meta).toBeGreaterThan(0);
  });
});
