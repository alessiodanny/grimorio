import { meRoute } from '#lib/server/api/me.ts';
import { scanLookupApi } from '#lib/server/api/scan.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { RequestHandler } from './$types';

/** A name typed in an unrecognized row of the scan (spec fase 10 parte H §3). */
export const GET: RequestHandler = (event) =>
	meRoute(event, () => scanLookupApi(getIndex(), event.url.searchParams));
