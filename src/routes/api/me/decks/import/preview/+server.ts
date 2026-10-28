import { meRoute, previewImportApi } from '#lib/server/api/me.ts';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { RequestHandler } from './$types';

/** What a text list would import, without saving (spec fase 4 §6.3). */
export const POST: RequestHandler = (event) =>
	meRoute(event, (user, body) => previewImportApi({ db, index: getIndex(), user }, body));
