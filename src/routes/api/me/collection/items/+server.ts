import { meRoute, setCollectionItemApi } from '#lib/server/api/me.ts';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { RequestHandler } from './$types';

/** Copies of one row of the collection (spec fase 4 §7.1); 0 removes it. */
export const PUT: RequestHandler = (event) =>
	meRoute(event, (user, body) => setCollectionItemApi({ db, index: getIndex(), user }, body));
