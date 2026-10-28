import { meRoute, moveCardApi } from '#lib/server/api/me.ts';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { RequestHandler } from './$types';

/** Moves a card to another board (spec fase 4 §6.7). */
export const POST: RequestHandler = (event) =>
	meRoute(event, (user, body) =>
		moveCardApi({ db, index: getIndex(), user }, event.params.id, body)
	);
