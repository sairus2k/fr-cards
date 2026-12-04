import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

// Runs against the production build (`vite build` first, see the test:e2e script), so the
// service worker and manifest are the ones that ship.
export default defineConfig({
  testDir: 'web/e2e',
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: `http://localhost:${PORT}`,
  },
  projects: [
    {
      name: 'phone',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: `vite preview --config web/vite.config.ts --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
  },
});
