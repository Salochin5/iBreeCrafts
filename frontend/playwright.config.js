import { defineConfig, devices } from "@playwright/test";

const PORT = 5055;

export default defineConfig({
 testDir: "e2e",
 timeout: 90_000,
 globalTimeout: 10 * 60_000, // each run is capped at 10 minutes
 workers: 1,
 forbidOnly: true,
 reporter: [["list"]],
 use: {
  // localhost is a secure context, so the Secure login cookie works over http.
  baseURL: `http://localhost:${PORT}`,
  trace: "retain-on-failure",
 },
 projects: [
  {
   name: "390",
   use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
   },
  },
  {
   name: "1280",
   use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
  },
 ],
 webServer: {
  command: "node backend/tests/e2e-server.js",
  cwd: "..",
  url: `http://localhost:${PORT}/api/products`,
  env: { PORT: String(PORT) },
  timeout: 120_000,
  reuseExistingServer: false,
  stdout: "pipe",
 },
});
