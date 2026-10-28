import { error } from '@sveltejs/kit';
import { requireUser } from '#lib/server/auth/guard.ts';
import {
	COLLECTION_EXPORT_FORMATS,
	exportCollection,
	type CollectionExportFormat
} from '#lib/server/collection/export.ts';
import { listItems } from '#lib/server/collection/repo.ts';
import { db } from '#lib/server/db/index.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { RequestHandler } from './$types';

/** `?format=tapped|moxfield`: the collection as a CSV file (spec fase 4 §7.3). */
export const GET: RequestHandler = async ({ locals, url }) => {
	const user = requireUser(locals, url);
	const format = url.searchParams.get('format') as CollectionExportFormat;
	if (!COLLECTION_EXPORT_FORMATS.includes(format)) error(404, 'Not found');
	const index = getIndex();
	if (!index) error(503, 'Loading');
	const csv = exportCollection(format, index, await listItems(db, user.id));
	return new Response(csv, {
		headers: {
			'content-type': 'text/csv; charset=utf-8',
			'content-disposition': `attachment; filename="tapped-collection-${format}.csv"`,
			'cache-control': 'no-store'
		}
	});
};
