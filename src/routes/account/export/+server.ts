import { requireUser } from '#lib/server/auth/guard.ts';
import { exportUser } from '#lib/server/auth/users.ts';
import { db } from '#lib/server/db/index.ts';
import type { RequestHandler } from './$types';

/** "Download my data" (spec fase 4 §8): everything we keep about the user, as a JSON file. */
export const GET: RequestHandler = async ({ locals, url }) => {
	const user = requireUser(locals, url);
	const data = await exportUser(db, user.id);
	return new Response(JSON.stringify(data, null, '\t'), {
		headers: {
			'content-type': 'application/json; charset=utf-8',
			'content-disposition': `attachment; filename="tapped-${data.exportedAt.slice(0, 10)}.json"`,
			'cache-control': 'no-store'
		}
	});
};
