import { json } from '@sveltejs/kit';
import { searchApi } from '#lib/server/api/handlers.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => {
	const { status, body, headers } = searchApi(getIndex(), url.searchParams);
	return json(body, { status, headers });
};
