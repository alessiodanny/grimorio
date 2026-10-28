import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { authEnabled, authProviders, callbackUrl } from '../../../src/lib/server/auth/config.ts';

const ORIGIN = 'https://tapped.example';
const ids = (env: Parameters<typeof authProviders>[0]) => [...authProviders(env, ORIGIN).keys()];

describe('authProviders', () => {
	it('is empty without credentials', () => {
		expect(ids({})).toEqual([]);
		expect(authEnabled({})).toBe(false);
	});

	it('needs both id and secret of a provider', () => {
		expect(ids({ GOOGLE_CLIENT_ID: 'g' })).toEqual([]);
		expect(ids({ GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: '  ' })).toEqual([]);
		expect(ids({ DISCORD_CLIENT_SECRET: 's' })).toEqual([]);
		expect(authEnabled({ GOOGLE_CLIENT_ID: 'g', DISCORD_CLIENT_SECRET: 's' })).toBe(false);
	});

	it('lists the configured providers in display order', () => {
		const env = {
			DISCORD_CLIENT_ID: 'd',
			DISCORD_CLIENT_SECRET: 'ds',
			GOOGLE_CLIENT_ID: 'g',
			GOOGLE_CLIENT_SECRET: 'gs'
		};
		expect(ids(env)).toEqual(['google', 'discord']);
		expect(authEnabled(env)).toBe(true);
		expect(ids({ GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 'gs' })).toEqual(['google']);
	});

	it('enables the fake provider only with TAPPED_FAKE_OAUTH=1', () => {
		expect(ids({ TAPPED_FAKE_OAUTH: '1' })).toEqual(['fake']);
		expect(authEnabled({ TAPPED_FAKE_OAUTH: '1' })).toBe(true);
		for (const flag of [undefined, '', '0', 'true', 'yes', ' 1'])
			expect(ids({ TAPPED_FAKE_OAUTH: flag }), String(flag)).toEqual([]);
	});

	it('sends the fake provider back to the server that was asked', () => {
		const fake = authProviders({ TAPPED_FAKE_OAUTH: '1' }, ORIGIN, 'http://localhost:5174').get(
			'fake'
		)!;
		expect(fake.authorizationUrl('s', 'v').origin).toBe('http://localhost:5174');
	});

	it('builds callback URLs without a language prefix', () => {
		expect(callbackUrl(ORIGIN, 'google')).toBe('https://tapped.example/auth/google/callback');
		expect(callbackUrl('http://localhost:5173', 'discord')).toBe(
			'http://localhost:5173/auth/discord/callback'
		);
	});
});

describe('deploy', () => {
	it('never turns on the fake sign-in or the fake translator', () => {
		const root = join(import.meta.dirname, '../../..');
		const files = [
			...readdirSync(join(root, 'deploy')).map((f) => join(root, 'deploy', f)),
			...readdirSync(join(root, '.github/workflows')).map((f) => join(root, '.github/workflows', f))
		];
		for (const file of files) {
			const text = readFileSync(file, 'utf8');
			expect(text, file).not.toMatch(/TAPPED_FAKE_(OAUTH|TRANSLATOR)/);
		}
	});
});
