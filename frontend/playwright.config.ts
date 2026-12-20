import { defineConfig } from "@playwright/test";
const port = process.env.PLAYWRIGHT_FRONTEND_PORT ?? "5173";
if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535)
  throw Error("PLAYWRIGHT_FRONTEND_PORT must be a valid port number.");
const baseURL = `http://127.0.0.1:${port}`;
export default defineConfig({
  workers: 2,
  timeout: 30000,
  use: { baseURL, screenshot: "only-on-failure" },
  webServer: [
    ...(process.env.LIVE_API
      ? [
          {
            command:
              process.env.LIVE_API +
              " -m uvicorn app.main:app --host 127.0.0.1 --port 8000",
            url: "http://127.0.0.1:8000/health",
          },
        ]
      : []),
    {
      command: `node node_modules/vite/bin/vite.js --mode test --host 127.0.0.1 --port ${port} --strictPort`,
      url: baseURL,
      env: {
        VITE_DEV_FIXTURE_MODE: "false",
        VITE_BACKEND_URL: "http://127.0.0.1:8000",
      },
    },
  ],
});
