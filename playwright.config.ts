import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: 'tests/e2e',
	testMatch: '**/*.e2e.{ts,js}',
	webServer: { command: 'pnpm build && pnpm preview', port: 4173 }
});
