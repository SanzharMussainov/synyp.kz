import { defineConfig } from "@playwright/test";
import { guard } from "./e2e/guard";
guard();
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45000,
  expect: { timeout: 10000 },
  reporter: [
    ["list"],
    ["html", { open: "never" }],
    ["json", { outputFile: "test-results/e2e-results.json" }],
  ],
  use: {
    baseURL: "http://127.0.0.1:3003",
    browserName: "chromium",
    viewport: { width: 1440, height: 900 },
    // Avoid saving email verification fragments or session cookies in traces.
    trace: "off",
    screenshot: "only-on-failure",
    video: "off",
  },
});
