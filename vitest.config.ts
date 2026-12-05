import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    globals: false,
    include: ["tests/**/*.test.ts", "scripts/**/*.test.ts"],
  },
  resolve: {
    alias: {
      // Mock-Alias gehoert in vitest, NIE in tsconfig.json (PROF-OBS-08).
      obsidian: fileURLToPath(new URL("./tests/vendor/kit/obsidian-mock.ts", import.meta.url)),
    },
  },
});
