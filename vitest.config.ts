import { defineConfig } from 'vitest/config';

// Unit tests live beside the code in src/** and run under Vitest. The scenario corpus in audit/corpus is a gate too:
// it runs the sentences a shopkeeper actually says through the parser and the ask layer and fails on a wrong reading.
// The browser journeys live in tests/e2e and run under Playwright.
export default defineConfig({
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'audit/**/*.test.ts'],
    environment: 'node',
  },
});
