import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";

const e2eConnectionString = process.env.E2E_CONNECTIONSTRING;
if (!e2eConnectionString) {
  throw new Error(
    "E2E_CONNECTIONSTRING is not set. Point it at a test database, never production.",
  );
}

export default defineConfig({
  testDir: "./e2e",
  globalTeardown: "./e2e/global-teardown",

  use: {
    baseURL: "http://localhost:5173",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },

  webServer: [
    {
      command: "bun start",
      url: "http://localhost:3333/api/v0/user/me",
      // Must be false: the E2E flag and test DB only reach a server we start.
      reuseExistingServer: false,
      env: { E2E: "true", CONNECTIONSTRING: e2eConnectionString },
    },
    {
      command: "bunx vite --port 5173 --strictPort",
      cwd: "./frontend",
      url: "http://localhost:5173",
      reuseExistingServer: true,
    },
  ],

  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
