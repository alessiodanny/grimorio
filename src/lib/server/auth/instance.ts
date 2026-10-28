/** The sign-in providers of the running app, from the environment (spec fase 4 §11). */
import {
	DISCORD_CLIENT_ID,
	DISCORD_CLIENT_SECRET,
	GOOGLE_CLIENT_ID,
	GOOGLE_CLIENT_SECRET,
	TAPPED_FAKE_OAUTH
} from '$app/env/private';
import { PUBLIC_SITE_URL } from '$app/env/public';
import { authEnabled, authProviders } from './config.ts';
import type { OAuthProvider, ProviderId } from './providers.ts';

// Read on every call (cheap): the values are fixed in production, the tests change them.
const env = () => ({
	GOOGLE_CLIENT_ID,
	GOOGLE_CLIENT_SECRET,
	DISCORD_CLIENT_ID,
	DISCORD_CLIENT_SECRET,
	TAPPED_FAKE_OAUTH
});

/**
 * The providers, with redirect URIs on `PUBLIC_SITE_URL` when set (production: exactly the URIs registered
 * with Google and Discord, whatever Host header arrives), else on the origin of the request (development).
 * The fake provider always uses the origin of the request.
 */
export const providersFor = (url: URL): Map<ProviderId, OAuthProvider> =>
	authProviders(env(), PUBLIC_SITE_URL ?? url.origin, url.origin);

/** Whether sign-in is on (the "Sign in" link and /login exist only then). */
export const signInEnabled = (): boolean => authEnabled(env());
