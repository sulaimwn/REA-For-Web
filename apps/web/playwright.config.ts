import { defineConfig } from '@playwright/test';

/** One build, started twice: with uploads of its own, and as on Cloudflare, with uploads on another server. */
const server = (port: number, env: Record<string, string>) => ({ command: `npm run start -- --hostname 127.0.0.1 --port ${port}`, url: `http://127.0.0.1:${port}`, env });
/** On GitHub a deploy waits for these: one more try for a slow machine, no forgotten test.only, problems shown in the run. */
const ci = !!process.env.CI;

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: ci ? [['github'], ['list']] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:3217',
    viewport: { width: 1440, height: 900 },
    ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
  },
  webServer: [
    server(3217, { PIPELINE_STORAGE: 'local', PIPELINE_PUBLIC_UPLOADS: '0' }),
    server(3218, { REA_UPLOAD_ORIGIN: 'https://uploads.reaforweb.com' }), // two-servers.spec.ts
  ],
});
