import { meRoute } from '#lib/server/api/me.ts';
import { scanPrintingsApi } from '#lib/server/api/scan.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { RequestHandler } from './$types';

/** Every printing of a card, for «Altra stampa» in the scan (spec fase 10 parte H §3). */
export const GET: RequestHandler = (event) =>
	meRoute(event, () => scanPrintingsApi(getIndex(), event.url.searchParams));
