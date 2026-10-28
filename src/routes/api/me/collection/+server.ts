import { clearCollectionApi, meRoute } from '#lib/server/api/me.ts';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { RequestHandler } from './$types';

/** Empties the collection (spec fase 4 §7.1). */
export const DELETE: RequestHandler = (event) =>
	meRoute(event, (user) => clearCollectionApi({ db, index: getIndex(), user }));
