/**
 * Sign-in providers (spec fase 4 §4.1). `arctic` does only the OAuth exchange (authorization URL,
 * state, PKCE, token); we read the provider's id and name and drop the tokens. No email scope.
 */
import { decodeIdToken, Discord, Google } from 'arctic';

export type ProviderId = 'google' | 'discord' | 'fake';
export const PROVIDER_IDS: readonly ProviderId[] = ['google', 'discord', 'fake'];

/** Who signed in, as the provider says. `name` may be empty: the caller picks a fallback. */
export interface ProviderIdentity {
	id: string;
	name: string;
}

export interface OAuthProvider {
	id: ProviderId;
	authorizationUrl(state: string, codeVerifier: string): URL;
	/** Exchanges the code and reads id and name; throws `OAuthError` on any unexpected answer. */
	identify(code: string, codeVerifier: string): Promise<ProviderIdentity>;
}

/** Any failure of the exchange. The message never contains tokens or secrets. */
export class OAuthError extends Error {
	constructor(message: string, options?: { cause?: unknown }) {
		super(message, options);
		this.name = 'OAuthError';
	}
}

export const NAME_MAX = 40;
const cleanName = (raw: unknown) =>
	typeof raw === 'string' ? raw.normalize('NFC').trim().slice(0, NAME_MAX).trim() : '';

/** Runs the token exchange, turning every arctic error (network, OAuth error, bad body) into `OAuthError`. */
async function exchange<T>(provider: ProviderId, run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (err) {
		if (err instanceof OAuthError) throw err;
		const kind = err instanceof Error ? err.name : 'unknown error';
		throw new OAuthError(`${provider}: token exchange failed (${kind})`, { cause: err });
	}
}

export function googleProvider(
	clientId: string,
	clientSecret: string,
	redirectUri: string
): OAuthProvider {
	const google = new Google(clientId, clientSecret, redirectUri);
	return {
		id: 'google',
		authorizationUrl: (state, codeVerifier) =>
			google.createAuthorizationURL(state, codeVerifier, ['openid', 'profile']),
		async identify(code, codeVerifier) {
			// The ID token comes straight from Google's token endpoint over TLS: no signature check needed.
			const claims = await exchange('google', async () => {
				const tokens = await google.validateAuthorizationCode(code, codeVerifier);
				return decodeIdToken(tokens.idToken()) as { sub?: unknown; name?: unknown };
			});
			if (typeof claims.sub !== 'string' || claims.sub === '')
				throw new OAuthError('google: ID token without sub');
			return { id: claims.sub, name: cleanName(claims.name) };
		}
	};
}

export function discordProvider(
	clientId: string,
	clientSecret: string,
	redirectUri: string,
	fetchFn: typeof fetch = fetch
): OAuthProvider {
	const discord = new Discord(clientId, clientSecret, redirectUri);
	return {
		id: 'discord',
		authorizationUrl: (state, codeVerifier) =>
			discord.createAuthorizationURL(state, codeVerifier, ['identify']),
		async identify(code, codeVerifier) {
			const user = await exchange('discord', async () => {
				const tokens = await discord.validateAuthorizationCode(code, codeVerifier);
				const res = await fetchFn('https://discord.com/api/users/@me', {
					headers: { Authorization: `Bearer ${tokens.accessToken()}` }
				});
				if (!res.ok) throw new OAuthError(`discord: /users/@me answered ${res.status}`);
				return (await res.json()) as { id?: unknown; global_name?: unknown; username?: unknown };
			});
			if (typeof user.id !== 'string' || user.id === '')
				throw new OAuthError('discord: user without id');
			return { id: user.id, name: cleanName(user.global_name) || cleanName(user.username) };
		}
	};
}

/**
 * Test-only provider (`TAPPED_FAKE_OAUTH=1`): the "provider" is the page `/auth/fake-provider`, which sends back a
 * code `<id>:<name>`. No network.
 */
export function fakeProvider(origin: string): OAuthProvider {
	return {
		id: 'fake',
		authorizationUrl(state) {
			const url = new URL('/auth/fake-provider', origin);
			url.searchParams.set('state', state);
			return url;
		},
		async identify(code) {
			const at = code.indexOf(':');
			const id = at < 0 ? code : code.slice(0, at);
			if (!/^[\w-]{1,64}$/.test(id)) throw new OAuthError('fake: invalid code');
			return { id, name: at < 0 ? '' : cleanName(code.slice(at + 1)) };
		}
	};
}
