import { db } from '#lib/server/db/index.ts';
import { recentDecks } from '#lib/server/deck/repo.ts';
import { scanEnabled } from '#lib/server/scan/instance.ts';
import type { PageServerLoad } from './$types';

/**
 * The «Scansiona» page (spec fase 10 parte H §3): without an account it explains and leads to the
 * login; with one, whether the scan is on and the decks the burst can go to. Never cached.
 */
export const load: PageServerLoad = async ({ locals, setHeaders }) => {
	setHeaders({ 'cache-control': 'private, no-store' });
	const user = locals.user;
	if (!user) return { signedIn: false as const };
	return {
		signedIn: true as const,
		enabled: scanEnabled(),
		userId: user.id,
		decks: await recentDecks(db, user.id, 200)
	};
};
