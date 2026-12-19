import { defineConfig } from "@playwright/test";
export default defineConfig({
  workers: 2,
  timeout: 30000,
  use: { baseURL: "http://127.0.0.1:5173", screenshot: "only-on-failure" },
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
      command: "npm run dev -- --host 127.0.0.1 --strictPort",
      url: "http://127.0.0.1:5173",
      env: {
        VITE_DEV_FIXTURE_MODE: "false",
        VITE_BACKEND_URL: "http://127.0.0.1:8000",
      },
    },
  ],
});
