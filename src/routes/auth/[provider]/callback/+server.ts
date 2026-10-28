import { redirect } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { completeOAuth } from '#lib/server/auth/flow.ts';
import { providersFor } from '#lib/server/auth/instance.ts';
import type { RequestHandler } from './$types';

/** Back from the provider (spec fase 4 §4.2): signs in or links, then goes on. */
export const GET: RequestHandler = async (event) => {
	redirect(303, await completeOAuth(event, providersFor(event.url.origin), db));
};
