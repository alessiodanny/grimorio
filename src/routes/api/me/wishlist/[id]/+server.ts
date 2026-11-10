import { meRoute, removeWishApi } from '#lib/server/api/me.ts';
import { db } from '#lib/server/db/index.ts';
import type { RequestHandler } from './$types';

/** A card out of the wishlist (fase 10 §8). */
export const DELETE: RequestHandler = (event) =>
	meRoute(event, (user) => removeWishApi({ db, index: null, user }, event.params.id));
