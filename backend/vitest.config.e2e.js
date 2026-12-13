import { defineConfig } from "vitest/config";

import { decorators } from "./vitest.swc.js";

// API tests: the whole app with a real PostgreSQL, Redis and S3 storage.
// Run them with scripts/test-all.sh (it starts them in Docker).
export default defineConfig({
  plugins: [decorators()],
  test: {
    globals: true,
    root: "./",
    include: ["test/**/*.e2e-spec.js"],
    // all files share one database, so run them one by one
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
