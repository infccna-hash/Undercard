import { defineConfig } from "vitest/config";

const src = new URL("./src", import.meta.url).pathname;

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    setupFiles: ["src/test/setup.ts"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
  resolve: {
    alias: [
      { find: "server-only", replacement: `${src}/test/server-only-stub.ts` },
      { find: /^@\//, replacement: `${src}/` },
    ],
  },
});
