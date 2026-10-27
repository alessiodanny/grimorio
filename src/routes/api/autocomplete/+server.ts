import { json } from '@sveltejs/kit';
import { autocompleteApi } from '#lib/server/api/handlers.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => {
	const { status, body, headers } = autocompleteApi(getIndex(), url.searchParams);
	return json(body, { status, headers });
};
