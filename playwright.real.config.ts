import { defineConfig, devices } from '@playwright/test'

/**
 * QA with the real GitHub (`docs/testing.md` §9.7). Not part of CI. Needs a private test repository:
 * `KNOVITES_QA_REPO=owner/name-test KNOVITES_QA_TOKEN=… pnpm exec playwright test -c playwright.real.config.ts`
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: '*.qa.ts',
  workers: 3,
  fullyParallel: true,
  retries: 0,
  timeout: 150_000,
  expect: { timeout: 20_000 },
  reporter: 'list',
  // A trace would contain the token.
  use: { baseURL: 'http://127.0.0.1:4175', trace: 'off', ...devices['Desktop Chrome'] },
  webServer: {
    command: 'pnpm exec vite preview --host 127.0.0.1 --port 4175 --strictPort',
    url: 'http://127.0.0.1:4175',
    reuseExistingServer: false,
  },
})
