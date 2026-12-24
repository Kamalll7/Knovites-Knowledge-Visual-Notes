import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: 'production.spec.ts',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      // The Content Security Policy exists only in a build. Served from a folder, as on GitHub Pages.
      name: 'production',
      testMatch: 'production.spec.ts',
      use: { ...devices['Desktop Chrome'], baseURL: 'http://127.0.0.1:4174/some/folder/' },
    },
  ],
  webServer: [
    {
      command: 'pnpm dev --host 127.0.0.1 --port 4173 --strictPort',
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: !process.env.CI,
    },
    {
      command:
        'pnpm exec vite build && pnpm exec vite preview --base /some/folder/ --host 127.0.0.1 --port 4174 --strictPort',
      url: 'http://127.0.0.1:4174/some/folder/',
      reuseExistingServer: false,
    },
  ],
})
