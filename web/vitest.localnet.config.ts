import path from "node:path";
import { defineConfig } from "vitest/config";

// Runs the program client against a local validator. See scripts/localnet.itest.ts.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname), "server-only": path.resolve(__dirname, "test/server-only.ts") } },
  test: { include: ["scripts/**/*.itest.ts"], testTimeout: 60_000, hookTimeout: 60_000 },
});
