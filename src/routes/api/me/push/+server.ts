import { deletePushApi, meRoute, savePushApi } from '#lib/server/api/me.ts';
import { db } from '#lib/server/db/index.ts';
import type { RequestHandler } from './$types';

/** This device receives push notifications (fase 10 §7.2). */
export const PUT: RequestHandler = (event) =>
	meRoute(event, (user, body) => savePushApi({ db, index: null, user }, body));

/** This device no longer does: `?endpoint=…`. */
export const DELETE: RequestHandler = (event) =>
	meRoute(event, (user) =>
		deletePushApi({ db, index: null, user }, event.url.searchParams.get('endpoint') ?? '')
	);
