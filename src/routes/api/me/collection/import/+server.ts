import { collectionImportApi } from '#lib/server/api/me.ts';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { RequestHandler } from './$types';

/** A collection file: preview, or save with `confirm=1` (spec fase 4 §7.3). Multipart, not JSON. */
export const POST: RequestHandler = (event) =>
	collectionImportApi(event, { db, index: getIndex() });
