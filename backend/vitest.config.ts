import { defineConfig } from "vitest/config";

// The tests talk to a real PostgreSQL (TEST_DATABASE_URL). One file at a time: they share that database.
export default defineConfig({
  // a cheaper password hash than in production (2^14 instead of 2^17), so the hundreds of sign-ins of the tests stay quick
  test: { include: ["test/**/*.test.ts"], fileParallelism: false, testTimeout: 20_000, hookTimeout: 30_000, env: { SCRYPT_LOG_N: "14" } },
});
