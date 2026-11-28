import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/models/**/*.test.ts", "tests/domain/**/*.test.ts"],
    environment: "node",
    testTimeout: 30000,
  },
});
