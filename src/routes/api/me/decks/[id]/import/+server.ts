import { importApi, meRoute } from '#lib/server/api/me.ts';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { RequestHandler } from './$types';

/** Replaces the cards of a deck with a text list (spec fase 4 §6.3). */
export const POST: RequestHandler = (event) =>
	meRoute(event, (user, body) => importApi({ db, index: getIndex(), user }, event.params.id, body));
