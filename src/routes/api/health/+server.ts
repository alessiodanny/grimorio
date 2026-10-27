import { json } from '@sveltejs/kit';
import { healthApi } from '#lib/server/api/handlers.ts';
import { sql } from '#lib/server/db/index.ts';
import type { RequestHandler } from './$types';

/** Healthcheck di Docker (deploy/docker-compose.prod.yml): non è limitato e non usa l'indice. */
export const GET: RequestHandler = async () => {
	const { status, body, headers } = await healthApi(() => sql`select 1`);
	return json(body, { status, headers });
};
