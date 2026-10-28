import { createDeckApi, meRoute } from '#lib/server/api/me.ts';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { RequestHandler } from './$types';

/** New deck (spec fase 4 §6.7). */
export const POST: RequestHandler = (event) =>
	meRoute(event, (user, body) => createDeckApi({ db, index: getIndex(), user }, body));
