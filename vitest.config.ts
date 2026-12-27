import { cloudflareTest } from "@cloudflare/vitest-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "shared", include: ["src/shared/**/*.test.ts"], environment: "node" } },
      {
        plugins: [react()],
        test: { name: "client", include: ["src/{map,ui}/**/*.test.{ts,tsx}"], environment: "jsdom" },
      },
      {
        plugins: [cloudflareTest({ config: true })],
        test: { name: "server", include: ["src/server/**/*.test.ts"] },
      },
    ],
  },
});
