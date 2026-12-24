import { defineConfig } from "vitest/config";

// API tests: the whole app with a real PostgreSQL, Redis and S3 storage.
// Run them with scripts/test-all.sh (it starts them in Docker).
export default defineConfig({
  test: {
    globals: true,
    root: "./",
    include: ["test/**/*.e2e-spec.ts"],
    // all files share one database, so run them one by one
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
