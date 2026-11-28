import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests. They need the web service on localhost:8090: in a clone
 * of https://github.com/cvc5/webservice, run `scripts/run-local.sh`.
 *
 *   npx playwright install chromium   # once
 *   npm run e2e
 *
 * To test a build: `BASE_URL='http://localhost:4300/?api=http://localhost:8090/cvc5services/' npm run e2e`.
 */
const deployed = process.env['BASE_URL'];

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: deployed ?? 'http://localhost:4200/',
    colorScheme: 'light',
    trace: 'retain-on-failure',
    permissions: ['clipboard-read', 'clipboard-write'],
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 880 } },
      grepInvert: /@phone-only/,
    },
    { name: 'phone', use: { ...devices['Pixel 7'] }, grep: /@phone/ },
  ],
  webServer: deployed
    ? undefined
    : {
        command: 'npm start',
        url: 'http://localhost:4200/',
        reuseExistingServer: true,
        timeout: 120_000,
      },
});
