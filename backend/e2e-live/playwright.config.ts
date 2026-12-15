import { defineConfig, devices } from "@playwright/test";

/*
 * The checks of a running system: the real server, its database, real files. They are not part of `npm run e2e`.
 * From the top of the repository: npm run e2e:live
 *
 *   LIVE_URL       where the system answers (default: the local trial on port 8790)
 *   LIVE_PASSWORD  the password of the demo accounts (DEMO_PASSWORD of that server)
 *
 * The run needs the demo accounts and demo data, and it adds one delivery each time: use it on a trial system,
 * never on the lab's real records.
 */
export default defineConfig({
  testDir: ".",
  // one screen after the other: the tests share one server and one database
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: "list",
  timeout: 60_000,
  use: { baseURL: process.env.LIVE_URL ?? "http://localhost:8790", trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "live", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, channel: process.env.CI ? undefined : (process.env.PW_CHANNEL ?? "msedge") } },
  ],
});
