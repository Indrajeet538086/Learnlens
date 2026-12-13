import { defineConfig } from "vitest/config";

import { decorators } from "./vitest.swc.js";

export default defineConfig({
  plugins: [decorators()],
  test: {
    globals: true,
    root: "./",
    include: ["**/*.spec.js"],
    exclude: ["node_modules", "dist"],
    // values the code reads when it is imported
    env: {
      DATABASE_URL: "postgresql://test:test@localhost:5432/test",
      JWT_SECRET: "a-long-random-secret-used-only-by-the-tests",
    },
  },
});
