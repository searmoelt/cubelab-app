import { defineConfig } from "@playwright/test";

// Set CHROME_PATH to use a specific Chrome/Chromium binary; otherwise the installed "chrome" channel is used.
const chromePath = process.env.CHROME_PATH;

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://localhost:3111",
    locale: "en-US",
    viewport: { width: 1440, height: 900 },
    ...(chromePath ? { launchOptions: { executablePath: chromePath, args: ["--no-sandbox"] } } : { channel: "chrome" }),
  },
  webServer: {
    command: "npm run dev -- -p 3111",
    url: "http://localhost:3111",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
