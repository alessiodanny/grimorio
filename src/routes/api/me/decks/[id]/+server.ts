import { deleteDeckApi, meRoute, updateDeckApi } from '#lib/server/api/me.ts';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { RequestHandler } from './$types';

/** Name, format, description, visibility, cover of a deck (spec fase 4 §6.7). */
export const PATCH: RequestHandler = (event) =>
	meRoute(event, (user, body) =>
		updateDeckApi({ db, index: getIndex(), user }, event.params.id, body)
	);

export const DELETE: RequestHandler = (event) =>
	meRoute(event, (user) => deleteDeckApi({ db, index: getIndex(), user }, event.params.id));
