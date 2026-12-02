import { defineConfig } from '@playwright/test';

// E2E na działającej aplikacji z danymi z seeda: WEB_URL=http://localhost:8088 npx playwright test
export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  use: { baseURL: process.env.WEB_URL ?? 'http://localhost:8088', locale: 'pl-PL', trace: 'retain-on-failure' },
});
