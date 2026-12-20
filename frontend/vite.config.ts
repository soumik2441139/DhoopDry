import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig(({ mode }) => ({
  plugins: [tailwindcss()],
  server: { port: 5173, hmr: mode === "test" ? false : undefined, fs: { allow: [".", "../fixtures"] } },
}));
