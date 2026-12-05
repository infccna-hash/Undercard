import { availableParallelism } from "node:os";
import { defineConfig } from "vitest/config";

const src = new URL("./src", import.meta.url).pathname;

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    setupFiles: ["src/test/setup.ts"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Each test file boots its own PGlite (Postgres in WASM). With one worker
    // per core, 22 files cold-start at once and setup hooks pass 60 s: on the
    // server, the default run had 7 HookTimeoutErrors in 6 files, and the same
    // suite at 4 workers had none (23 files, 242 tests, 144 s). A longer
    // timeout would only hide that. The cap is also never above cores - 1:
    // on a 2-core, 8 GB machine 4 workers get SIGKILLed for memory.
    maxWorkers: Math.min(4, Math.max(1, availableParallelism() - 1)),
  },
  resolve: {
    alias: [
      { find: "server-only", replacement: `${src}/test/server-only-stub.ts` },
      { find: /^@\//, replacement: `${src}/` },
    ],
  },
});
