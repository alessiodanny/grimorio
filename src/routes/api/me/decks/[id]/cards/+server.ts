import { meRoute, setCardApi } from '#lib/server/api/me.ts';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { RequestHandler } from './$types';

/** Copies of a card in a board (spec fase 4 §6.7); 0 removes it. */
export const PUT: RequestHandler = (event) =>
	meRoute(event, (user, body) =>
		setCardApi({ db, index: getIndex(), user }, event.params.id, body)
	);
