import { error } from '@sveltejs/kit';
import { exportDeck, EXPORT_FORMATS, type ExportFormat } from '#lib/deck/text-export.ts';
import { db } from '#lib/server/db/index.ts';
import { deckEntries } from '#lib/server/deck/entries.ts';
import { DECK_ID_RE, deckSlug } from '#lib/server/deck/ids.ts';
import { getDeckForViewer } from '#lib/server/deck/repo.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import type { RequestHandler } from './$types';

/** `?format=arena|mtgo|plain`: the deck as a text file (spec fase 4 §6.3), for whoever can see it. */
export const GET: RequestHandler = async ({ params, url, locals }) => {
	const format = url.searchParams.get('format') as ExportFormat;
	if (!DECK_ID_RE.test(params.id) || !EXPORT_FORMATS.includes(format)) error(404, 'Not found');
	const view = await getDeckForViewer(db, params.id, locals.user?.id ?? null);
	if (!view) error(404, 'Not found');
	const index = getIndex();
	if (!index) error(503, 'Loading');
	const text = exportDeck(format, deckEntries(index, view.cards));
	return new Response(text, {
		headers: {
			'content-type': 'text/plain; charset=utf-8',
			'content-disposition': `attachment; filename="${deckSlug(view.deck.name)}-${format}.txt"`,
			'cache-control': 'no-store'
		}
	});
};
