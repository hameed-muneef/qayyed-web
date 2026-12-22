import { defineConfig } from 'vitest/config';

// Unit tests live beside the code in src/** and run under Vitest.
// The browser journeys live in tests/e2e and run under Playwright.
export default defineConfig({
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'node',
  },
});
