import { meRoute, setKeyApi } from '#lib/server/api/me.ts';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { RequestHandler } from './$types';

/** The star of a key card of the main deck (fase 10 §6.3). */
export const PUT: RequestHandler = (event) =>
	meRoute(event, (user, body) => setKeyApi({ db, index: getIndex(), user }, event.params.id, body));
