import { json } from '@sveltejs/kit';
import { nlApi } from '#lib/server/api/handlers.ts';
import { nlService } from '#lib/server/nl/instance.ts';
import type { RequestHandler } from './$types';

/** Ricerca in linguaggio naturale (spec fase 3 §3.1): frase → query della nostra sintassi. */
export const POST: RequestHandler = async ({ request, getClientAddress }) => {
	const body = await request.json().catch(() => null);
	const service = nlService();
	const {
		status,
		body: out,
		headers
	} = await nlApi(
		service ? (text, locale, ip) => service.translate(text, locale, ip) : null,
		body,
		getClientAddress()
	);
	return json(out, { status, headers });
};
