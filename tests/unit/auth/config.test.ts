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

	it('builds callback URLs without a language prefix', () => {
		expect(callbackUrl(ORIGIN, 'google')).toBe('https://tapped.example/auth/google/callback');
		expect(callbackUrl('http://localhost:5173', 'discord')).toBe(
			'http://localhost:5173/auth/discord/callback'
		);
	});
});
