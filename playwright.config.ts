import { defineConfig, devices } from "@playwright/test";

const webPort = 34180;
const apiPort = 34181;
const web = `http://localhost:${webPort}`;
const api = `http://localhost:${apiPort}`;

export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  use: { ...devices["Desktop Chrome"], baseURL: web, trace: "retain-on-failure" },
  webServer: [
    {
      command: "npm run start:prod -w apps/api",
      url: `${api}/api/auth/me`,
      env: { NODE_ENV: "production", PORT: String(apiPort), WEB_ORIGIN: web },
    },
    {
      command: `npm run start -w apps/web -- --hostname localhost --port ${webPort}`,
      url: web,
    },
  ],
});
