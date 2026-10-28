import { meRoute, recentDecksApi } from '#lib/server/api/me.ts';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { RequestHandler } from './$types';

/** Decks changed last, for "Add to a deck" (spec fase 4 §6.2). */
export const GET: RequestHandler = (event) =>
	meRoute(event, (user) => recentDecksApi({ db, index: getIndex(), user }));
