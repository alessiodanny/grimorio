/**
 * Which sign-in providers are on (spec fase 4 §11): a provider needs both its id and its secret;
 * the fake one only `TAPPED_FAKE_OAUTH=1` (e2e tests; deploy/ never sets it). None configured: no sign-in.
 */
import {
	discordProvider,
	fakeProvider,
	googleProvider,
	type OAuthProvider,
	type ProviderId
} from './providers.ts';

export type AuthEnv = Partial<
	Record<
		| 'GOOGLE_CLIENT_ID'
		| 'GOOGLE_CLIENT_SECRET'
		| 'DISCORD_CLIENT_ID'
		| 'DISCORD_CLIENT_SECRET'
		| 'TAPPED_FAKE_OAUTH',
		string | undefined
	>
>;

/** Redirect URI registered with the provider: never localized (`/auth/*` is outside Paraglide). */
export const callbackUrl = (origin: string, provider: ProviderId) =>
	new URL(`/auth/${provider}/callback`, origin).toString();

const set = (value: string | undefined) => (value?.trim() ? value.trim() : null);

/**
 * Providers in display order. `origin` builds the redirect URIs of Google and Discord (`PUBLIC_SITE_URL`
 * when set); the fake provider always goes back to the server that was asked (`requestOrigin`).
 */
export function authProviders(
	env: AuthEnv,
	origin: string,
	requestOrigin: string = origin
): Map<ProviderId, OAuthProvider> {
	const providers = new Map<ProviderId, OAuthProvider>();
	const googleId = set(env.GOOGLE_CLIENT_ID);
	const googleSecret = set(env.GOOGLE_CLIENT_SECRET);
	if (googleId && googleSecret)
		providers.set('google', googleProvider(googleId, googleSecret, callbackUrl(origin, 'google')));
	const discordId = set(env.DISCORD_CLIENT_ID);
	const discordSecret = set(env.DISCORD_CLIENT_SECRET);
	if (discordId && discordSecret)
		providers.set(
			'discord',
			discordProvider(discordId, discordSecret, callbackUrl(origin, 'discord'))
		);
	if (env.TAPPED_FAKE_OAUTH === '1') providers.set('fake', fakeProvider(requestOrigin));
	return providers;
}

/** Whether sign-in is on at all, without building the providers. */
export function authEnabled(env: AuthEnv): boolean {
	return (
		(!!set(env.GOOGLE_CLIENT_ID) && !!set(env.GOOGLE_CLIENT_SECRET)) ||
		(!!set(env.DISCORD_CLIENT_ID) && !!set(env.DISCORD_CLIENT_SECRET)) ||
		env.TAPPED_FAKE_OAUTH === '1'
	);
}
