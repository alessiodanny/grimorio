import { defineConfig, devices } from '@playwright/test';

// Il server (Postgres di prova + build + `node build`) lo avvia il globalSetup, che imposta
// `E2E_BASE_URL`: la porta è libera solo a runtime, e i worker ereditano l'ambiente del processo principale.
export default defineConfig({
	testDir: 'tests/e2e',
	testMatch: '**/*.spec.ts',
	globalSetup: './tests/e2e/global-setup.ts',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: 0,
	reporter: 'list',
	use: {
		baseURL: process.env.E2E_BASE_URL,
		trace: 'retain-on-failure',
		// il server di prova ricava il protocollo da qui (vedi PROTOCOL_HEADER in global-setup.ts)
		extraHTTPHeaders: { 'x-e2e-proto': 'http' }
	},
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }]
});
