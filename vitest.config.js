import { defineConfig } from "vitest/config";

// Root tests only. app/ and functions/ run their own tests with yarn.
export default defineConfig({
  test: {
    include: ["test/**/*.test.js"],
  },
});
