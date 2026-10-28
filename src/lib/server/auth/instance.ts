/** The sign-in providers of the running app, from the environment (spec fase 4 §11). */
import {
	DISCORD_CLIENT_ID,
	DISCORD_CLIENT_SECRET,
	GOOGLE_CLIENT_ID,
	GOOGLE_CLIENT_SECRET,
	TAPPED_FAKE_OAUTH
} from '$app/env/private';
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

/** `origin` of the request: `ORIGIN` in production, so the redirect URIs match the registered ones. */
export const providersFor = (origin: string): Map<ProviderId, OAuthProvider> =>
	authProviders(env(), origin);

/** Whether sign-in is on (the "Sign in" link and /login exist only then). */
export const signInEnabled = (): boolean => authEnabled(env());
