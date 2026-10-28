import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	discordProvider,
	fakeProvider,
	googleProvider,
	OAuthError
} from '../../../src/lib/server/auth/providers.ts';

const REDIRECT = 'https://tapped.example/auth/x/callback';
const STATE = 'state-123';
const VERIFIER = 'verifier-0123456789-0123456789-0123456789-0123';

const b64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
/** An ID token as Google sends it; arctic does not check the signature, so any one will do. */
const idToken = (claims: object) => `${b64url({ alg: 'RS256' })}.${b64url(claims)}.c2ln`;

/** Global fetch as arctic sees it: answers the token endpoints. */
function stubTokenEndpoint(body: object, status = 200) {
	const calls: Request[] = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(async (input: Request) => {
			calls.push(input);
			return Response.json(body, { status });
		})
	);
	return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('googleProvider', () => {
	const google = googleProvider('gid', 'gsecret', REDIRECT);

	it('asks for openid and profile only, with state and PKCE', () => {
		const url = google.authorizationUrl(STATE, VERIFIER);
		expect(url.origin).toBe('https://accounts.google.com');
		expect(url.searchParams.get('scope')).toBe('openid profile');
		expect(url.searchParams.get('state')).toBe(STATE);
		expect(url.searchParams.get('code_challenge_method')).toBe('S256');
		expect(url.searchParams.get('code_challenge')).toBeTruthy();
		expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT);
	});

	it('reads sub and name from the ID token', async () => {
		const calls = stubTokenEndpoint({
			access_token: 'at',
			token_type: 'Bearer',
			expires_in: 3600,
			id_token: idToken({ sub: '1098', name: '  Jace Beleren  ', email: 'x@y.z' })
		});
		expect(await google.identify('code', VERIFIER)).toEqual({ id: '1098', name: 'Jace Beleren' });
		expect(calls[0].url).toBe('https://oauth2.googleapis.com/token');
		expect(await calls[0].text()).toContain('code_verifier=');
	});

	it('cuts long names and accepts a missing one', async () => {
		stubTokenEndpoint({
			access_token: 'a',
			token_type: 'Bearer',
			id_token: idToken({ sub: '1', name: 'x'.repeat(60) })
		});
		expect((await google.identify('code', VERIFIER)).name).toHaveLength(40);
		stubTokenEndpoint({ access_token: 'a', token_type: 'Bearer', id_token: idToken({ sub: '1' }) });
		expect(await google.identify('code', VERIFIER)).toEqual({ id: '1', name: '' });
	});

	it('turns OAuth errors and malformed answers into OAuthError', async () => {
		stubTokenEndpoint({ error: 'invalid_grant' }, 400);
		await expect(google.identify('code', VERIFIER)).rejects.toBeInstanceOf(OAuthError);
		stubTokenEndpoint({
			access_token: 'a',
			token_type: 'Bearer',
			id_token: idToken({ name: 'x' })
		});
		await expect(google.identify('code', VERIFIER)).rejects.toBeInstanceOf(OAuthError);
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				throw new TypeError('fetch failed');
			})
		);
		await expect(google.identify('code', VERIFIER)).rejects.toBeInstanceOf(OAuthError);
	});
});

describe('discordProvider', () => {
	const tokens = { access_token: 'discord-at', token_type: 'Bearer', expires_in: 604800 };

	it('asks for identify only, with state and PKCE', () => {
		const url = discordProvider('did', 'dsecret', REDIRECT).authorizationUrl(STATE, VERIFIER);
		expect(url.origin).toBe('https://discord.com');
		expect(url.searchParams.get('scope')).toBe('identify');
		expect(url.searchParams.get('state')).toBe(STATE);
		expect(url.searchParams.get('code_challenge_method')).toBe('S256');
	});

	it('reads id and global_name, falling back to username', async () => {
		stubTokenEndpoint(tokens);
		const me = vi.fn(async () =>
			Response.json({ id: '42', global_name: 'Chandra', username: 'chandra_n' })
		);
		const discord = discordProvider('did', 'dsecret', REDIRECT, me as unknown as typeof fetch);
		expect(await discord.identify('code', VERIFIER)).toEqual({ id: '42', name: 'Chandra' });
		const [url, init] = me.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('https://discord.com/api/users/@me');
		expect(init.headers).toEqual({ Authorization: 'Bearer discord-at' });

		const noGlobal = vi.fn(async () =>
			Response.json({ id: '42', global_name: null, username: 'chandra_n' })
		);
		const d2 = discordProvider('did', 'dsecret', REDIRECT, noGlobal as unknown as typeof fetch);
		expect(await d2.identify('code', VERIFIER)).toEqual({ id: '42', name: 'chandra_n' });
	});

	it('turns a failed /users/@me into OAuthError', async () => {
		stubTokenEndpoint(tokens);
		const me = vi.fn(async () => new Response('no', { status: 401 }));
		const discord = discordProvider('did', 'dsecret', REDIRECT, me as unknown as typeof fetch);
		const error = await discord.identify('code', VERIFIER).catch((e) => e);
		expect(error).toBeInstanceOf(OAuthError);
		expect(String(error.message)).not.toContain('discord-at');
	});
});

describe('fakeProvider', () => {
	const fake = fakeProvider('http://localhost:4173');

	it('sends to the local fake page with the state', () => {
		const url = fake.authorizationUrl(STATE, VERIFIER);
		expect(url.toString()).toBe('http://localhost:4173/auth/fake-provider?state=state-123');
	});

	it('decodes <id>:<name> codes', async () => {
		expect(await fake.identify('alice:Alice Liddell', VERIFIER)).toEqual({
			id: 'alice',
			name: 'Alice Liddell'
		});
		expect(await fake.identify('bob', VERIFIER)).toEqual({ id: 'bob', name: '' });
		await expect(fake.identify(':nobody', VERIFIER)).rejects.toBeInstanceOf(OAuthError);
		await expect(fake.identify('a b:c', VERIFIER)).rejects.toBeInstanceOf(OAuthError);
	});
});
