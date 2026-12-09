import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // the database tests share one database, so files must not run at the same time
    fileParallelism: false,
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
