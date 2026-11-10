import { meRoute } from '#lib/server/api/me.ts';
import { scanConfirmApi } from '#lib/server/api/scan.ts';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { RequestHandler } from './$types';

/** The scanned burst to the collection or a deck (spec fase 10 parte H §3). */
export const POST: RequestHandler = (event) =>
	meRoute(event, (user, body) => scanConfirmApi({ db, index: getIndex(), user }, body));
