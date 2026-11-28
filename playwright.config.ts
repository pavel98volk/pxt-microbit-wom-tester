import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  use: {
    baseURL: "http://localhost:5173/pxt-microbit-wom-tester/",
    channel: process.env.CI ? undefined : "chrome",
    headless: true,
  },
  webServer: {
    command: "npm run dev",
    url: "http://localhost:5173/pxt-microbit-wom-tester/",
    reuseExistingServer: true,
    timeout: 30_000,
  },
});
