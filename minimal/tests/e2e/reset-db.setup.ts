import { test as setup } from "@playwright/test";

setup("reset database", async ({ request }) => {
  // Clear posts by syncing an empty state - use the server's sync endpoint
  // to reset the database for a clean test run
  const response = await request.post("/api/sync", {
    data: {
      ops: [
        { sql: "DELETE FROM post_authors", params: [] },
        { sql: "DELETE FROM posts", params: [] },
      ],
    },
  });
  if (!response.ok()) {
    throw new Error(`Failed to reset DB: ${response.status()}`);
  }
});
