import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { execFileSync } from "node:child_process";

function buildRevision() {
  if (process.env.VITE_BUILD_REF?.trim()) return process.env.VITE_BUILD_REF.trim();
  try {
    const head = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const changes = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    return changes ? `${head}-dirty` : head;
  } catch {
    return "";
  }
}

export default defineConfig(({ mode, command }) => ({
  plugins: [tailwindcss()],
  define: command === "build" ? {
    "import.meta.env.VITE_BUILD_REF": JSON.stringify(buildRevision()),
  } : undefined,
  server: { port: 5173, hmr: mode === "test" ? false : undefined, fs: { allow: [".", "../fixtures"] } },
}));
