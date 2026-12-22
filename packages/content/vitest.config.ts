import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Checking a problem simulates minutes of traffic several times, longer than the default limit allows.
    testTimeout: 30_000,
    // Each worker keeps a core busy throughout; more of them than cores only slow each other down.
    maxWorkers: "50%",
  },
});
