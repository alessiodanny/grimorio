import { redirect } from '@sveltejs/kit';
import { startOAuth } from '#lib/server/auth/flow.ts';
import { providersFor } from '#lib/server/auth/instance.ts';
import type { RequestHandler } from './$types';

/** Sends to the provider (spec fase 4 §4.2). */
export const GET: RequestHandler = (event) => {
	// the provider's own site (or /auth/fake): an external redirect on purpose
	redirect(302, startOAuth(event, providersFor(event.url.origin)), { external: true });
};
