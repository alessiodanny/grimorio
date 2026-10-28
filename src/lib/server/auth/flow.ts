/**
 * The OAuth round trip (spec fase 4 §4.2): `/auth/<provider>` stores state, PKCE verifier and `next` in a
 * short-lived cookie and sends to the provider; `/auth/<provider>/callback` checks them, reads who signed
 * in, finds or creates the user and opens a session. Every failure lands on /login with a code, never a 500.
 */
import { error, type Cookies, type RequestEvent } from '@sveltejs/kit';
import { generateCodeVerifier, generateState } from 'arctic';
import * as m from '#lib/paraglide/messages.js';
import { pickLocale } from '#lib/ui/locale.ts';
import type { Db } from '../db/client.ts';
import { setSessionCookie } from './handle.ts';
import { localeOfPath, safeNext } from './next.ts';
import { OAuthError, PROVIDER_IDS, type OAuthProvider, type ProviderId } from './providers.ts';
import { createSession } from './session.ts';
import { signIn } from './users.ts';

const OAUTH_COOKIE = 'tapped_oauth';
const OAUTH_COOKIE_PATH = '/auth';
const OAUTH_COOKIE_SECONDS = 600;

export type LoginError = 'denied' | 'state' | 'failed';
export const LOGIN_ERRORS: readonly LoginError[] = ['denied', 'state', 'failed'];
export type AccountError = 'taken' | 'provider-linked';

interface Pending {
	provider: ProviderId;
	state: string;
	verifier: string;
	next: string | null;
}

type Event = Pick<RequestEvent, 'url' | 'cookies' | 'params' | 'locals' | 'request'>;

function providerOf(event: Event, providers: Map<ProviderId, OAuthProvider>): OAuthProvider {
	const id = event.params.provider as ProviderId;
	const provider = PROVIDER_IDS.includes(id) ? providers.get(id) : undefined;
	if (!provider) error(404, 'Not found');
	return provider;
}

function readPending(cookies: Cookies): Pending | null {
	const raw = cookies.get(OAUTH_COOKIE);
	if (!raw) return null;
	try {
		const value = JSON.parse(raw) as Partial<Pending>;
		if (typeof value.state !== 'string' || typeof value.verifier !== 'string') return null;
		return {
			provider: value.provider as ProviderId,
			state: value.state,
			verifier: value.verifier,
			next: safeNext(value.next)
		};
	} catch {
		return null;
	}
}

/** `GET /auth/<provider>?next=...`: the provider's authorization URL. */
export function startOAuth(event: Event, providers: Map<ProviderId, OAuthProvider>): string {
	const provider = providerOf(event, providers);
	const pending: Pending = {
		provider: provider.id,
		state: generateState(),
		verifier: generateCodeVerifier(),
		next: safeNext(event.url.searchParams.get('next'))
	};
	event.cookies.set(OAUTH_COOKIE, JSON.stringify(pending), {
		path: OAUTH_COOKIE_PATH,
		httpOnly: true,
		sameSite: 'lax',
		secure: event.url.protocol === 'https:',
		maxAge: OAUTH_COOKIE_SECONDS
	});
	return provider.authorizationUrl(pending.state, pending.verifier).toString();
}

/** `GET /auth/<provider>/callback`: where to send the browser once done (or failed). */
export async function completeOAuth(
	event: Event,
	providers: Map<ProviderId, OAuthProvider>,
	db: Db
): Promise<string> {
	const provider = providerOf(event, providers);
	const pending = readPending(event.cookies);
	event.cookies.delete(OAUTH_COOKIE, {
		path: OAUTH_COOKIE_PATH,
		secure: event.url.protocol === 'https:'
	});
	const next = pending?.next ?? null;
	const locale = localeOfPath(next) ?? pickLocale(event.request.headers.get('accept-language'));
	const fail = (code: LoginError) =>
		`/${locale}/login?error=${code}${next ? `&next=${encodeURIComponent(next)}` : ''}`;

	const params = event.url.searchParams;
	if (params.has('error')) return fail('denied');
	const code = params.get('code');
	if (
		!pending ||
		pending.provider !== provider.id ||
		!code ||
		params.get('state') !== pending.state
	)
		return fail('state');

	let identity;
	try {
		identity = await provider.identify(code, pending.verifier);
	} catch (err) {
		if (!(err instanceof OAuthError)) throw err;
		console.error(`[auth] ${err.message}`);
		return fail('failed');
	}

	const current = event.locals.user;
	const result = await signIn(
		db,
		provider.id,
		identity,
		current,
		m.user_fallback_name({}, { locale })
	);
	if (result.kind === 'taken' || result.kind === 'provider-linked')
		return `/${locale}/account?error=${result.kind}`;
	if (result.kind === 'linked') return next ?? `/${locale}/account`;
	if (!current) {
		const session = await createSession(db, result.userId);
		setSessionCookie(event.cookies, event.url, session.token, session.expiresAt);
	}
	return next ?? `/${locale}`;
}
