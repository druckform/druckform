import { defineConfig, devices } from "@playwright/test";

const url = "http://localhost:4329";

// Tests the built site, so run `pnpm build` first.
export default defineConfig({
  testDir: "tests/browser",
  outputDir: "test-results",
  forbidOnly: !!process.env.CI,
  use: { baseURL: url },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // Without --ignore-lock, Astro moves the server to the background when a coding agent runs it.
    command: "astro preview --port 4329 --ignore-lock",
    url,
    reuseExistingServer: false,
  },
});
