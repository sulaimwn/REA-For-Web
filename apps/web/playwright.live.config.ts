import { defineConfig } from '@playwright/test';

// An explicit look at the live site after a release: reading only. Nothing is uploaded and no model is asked.
export default defineConfig({
  testDir: './e2e',
  testMatch: ['explorer.spec.ts', 'ask.spec.ts'],
  grep: /opens, with its summary|fits the screen|follows what you pick|theme is remembered|answered from the map/,
  timeout: 110_000,
  use: {
    baseURL: 'https://reaforweb.com',
    viewport: { width: 1440, height: 900 },
    ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
  },
});
