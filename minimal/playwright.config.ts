import { defineConfig } from "@playwright/test";
import path from "node:path";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  globalSetup: "./tests/e2e/global-setup.ts",
  globalTeardown: "./tests/e2e/global-teardown.ts",
  use: {
    baseURL: "http://localhost:3001",
    trace: "on-first-retry",
    launchOptions: {
      executablePath: process.env.CHROMIUM_PATH || "/etc/profiles/per-user/usr/bin/chromium",
    },
  },
  projects: [
    {
      name: "setup-chromium",
      testMatch: /reset-db\.setup\.ts/,
      use: { browserName: "chromium" },
    },
    {
      name: "chromium",
      use: { browserName: "chromium" },
      dependencies: ["setup-chromium"],
    },
    {
      name: "setup-firefox",
      testMatch: /reset-db\.setup\.ts/,
      use: {
        browserName: "firefox",
        launchOptions: {
          executablePath: process.env.FIREFOX_PATH || path.join(__dirname, "firefox-pw.sh"),
        },
      },
      dependencies: ["chromium"],
    },
    {
      name: "firefox",
      use: {
        browserName: "firefox",
        launchOptions: {
          executablePath: process.env.FIREFOX_PATH || path.join(__dirname, "firefox-pw.sh"),
        },
      },
      dependencies: ["setup-firefox"],
    },
  ],
});
