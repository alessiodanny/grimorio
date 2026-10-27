import { json } from '@sveltejs/kit';
import { cardApi } from '#lib/server/api/handlers.ts';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	const { status, body, headers } = await cardApi(getIndex(), db, params.id);
	return json(body, { status, headers });
};
