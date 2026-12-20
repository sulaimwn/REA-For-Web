import { defineConfig } from '@playwright/test';

// Explicit live check. No interception, file uploads or local server.
export default defineConfig({
  testDir: './e2e',
  testMatch: 'ipc.spec.ts',
  grep: /Tiny Electron answers/,
  timeout: 110_000,
  use: {
    baseURL: 'https://reaforweb.com',
    ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
  },
});
