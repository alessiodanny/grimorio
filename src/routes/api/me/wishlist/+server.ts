import { meRoute, saveWishApi } from '#lib/server/api/me.ts';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { RequestHandler } from './$types';

/** A card of the wishlist (fase 10 §8): added or changed with its thresholds. */
export const PUT: RequestHandler = (event) =>
	meRoute(event, (user, body) => saveWishApi({ db, index: getIndex(), user }, body));
