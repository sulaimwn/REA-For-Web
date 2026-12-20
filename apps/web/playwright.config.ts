import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:3217';
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
  },
  webServer: {
    command: 'npm run start -- --hostname 127.0.0.1 --port 3217',
    url: baseURL,
    env: { PIPELINE_STORAGE: 'local', PIPELINE_PUBLIC_UPLOADS: '0' },
  },
});
