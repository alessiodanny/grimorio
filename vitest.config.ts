import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'unit',
					environment: 'node',
					include: ['tests/unit/**/*.{test,spec}.ts', 'src/**/*.{test,spec}.ts']
				}
			},
			{
				extends: './vite.config.ts',
				test: {
					name: 'int',
					environment: 'node',
					include: ['tests/int/**/*.{test,spec}.ts'],
					// first run pulls/starts a Postgres container
					hookTimeout: 120_000,
					testTimeout: 30_000
				}
			}
		]
	}
});
