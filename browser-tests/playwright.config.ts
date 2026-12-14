import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests of the main user flows. They need a running stack with an
 * empty database, email sent to Mailpit (`--profile dev-mail`, SMTP_HOST=mailpit)
 * and SETUP_CODE in the environment. See README.md "Development and verification".
 */
export default defineConfig({
  testDir: './tests',
  // One shared database: the flows build on each other and run in order.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.WEB_URL ?? 'http://localhost:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'en-US',
    ...devices['Desktop Chrome'],
    launchOptions: {
      // Another local dev server may answer on ::1; the stack listens on 127.0.0.1.
      args: ['--host-resolver-rules=MAP localhost 127.0.0.1'],
    },
  },
});
