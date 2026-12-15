import { defineConfig } from 'vitest/config';

// the website's own tests (the comic reader's logic); the server has its own config and tests in server/
export default defineConfig({
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
