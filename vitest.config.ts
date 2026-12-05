import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Since vitest 4 the default exclude no longer covers dist/, where tsc emits compiled copies of the tests.
    include: ["src/**/*.test.ts"],
    setupFiles: ["src/test-setup.ts"],
  },
});
