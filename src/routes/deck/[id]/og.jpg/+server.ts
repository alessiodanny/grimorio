import { error } from '@sveltejs/kit';
import { formatName } from '#lib/deck/format-names.ts';
import { deckStats } from '#lib/deck/stats.ts';
import * as m from '#lib/paraglide/messages.js';
import { localeOfPath } from '#lib/server/auth/next.ts';
import { db } from '#lib/server/db/index.ts';
import { DECK_ID_RE } from '#lib/server/deck/ids.ts';
import { getDeckForViewer } from '#lib/server/deck/repo.ts';
import { getIndex } from '#lib/server/index/holder.ts';
import { renderDeckImage, type Fonts } from '#lib/server/og/deck-image.ts';
import { deckPage } from '#lib/server/pages/decks.ts';
import type { RequestHandler } from './$types';

/** The fonts from the site itself (`static/fonts`): the same path in development and in production. */
let fonts: Promise<Fonts> | undefined;
const loadFonts = (fetcher: typeof fetch) =>
	(fonts ??= (async () => {
		const read = async (file: string) => {
			const response = await fetcher(`/fonts/${file}`);
			if (!response.ok) throw new Error(`font ${file}: ${response.status}`);
			return response.arrayBuffer();
		};
		const [regular, bold] = await Promise.all([
			read('inter-latin-400-normal.woff'),
			read('inter-latin-700-normal.woff')
		]);
		return { regular, bold };
	})().catch((err) => {
		fonts = undefined;
		throw err;
	}));

/** The last images drawn, by deck, language and version (spec fase 12 §2). */
const CACHE_SIZE = 50;
const cache = new Map<string, Uint8Array>();

/**
 * The social preview of a public deck (spec fase 12 §5). A private deck, or one that does not exist,
 * is a 404 like its page. The image changes with the deck and with the day's prices.
 */
export const GET: RequestHandler = async ({ params, url, fetch, request }) => {
	if (!DECK_ID_RE.test(params.id)) error(404, 'Not found');
	const view = await getDeckForViewer(db, params.id, null);
	if (!view) error(404, 'Not found');
	const index = getIndex();
	if (!index) error(503, 'Loading');

	const locale = localeOfPath(url.pathname) === 'it' ? 'it' : 'en';
	const version = `${view.deck.updatedAt.getTime()}-${index.builtAt.getTime()}`;
	const etag = `"${locale}-${version}"`;
	const headers = {
		'content-type': 'image/jpeg',
		'cache-control': 'public, max-age=86400',
		etag
	};
	if (request.headers.get('if-none-match') === etag)
		return new Response(null, { status: 304, headers });

	const key = `${view.deck.id}:${etag}`;
	let image = cache.get(key);
	if (!image) {
		const page = deckPage(index, view);
		const stats = deckStats(page.entries);
		const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' });
		const count = stats.counts.main + stats.counts.commander;
		const author = view.owner.displayName;
		image = await renderDeckImage(
			{
				name: view.deck.name,
				subtitle: view.deck.format
					? m.og_deck_subtitle({ format: formatName(view.deck.format), author }, { locale })
					: m.og_deck_subtitle_no_format({ author }, { locale }),
				identity: stats.identity,
				stats: m.og_deck_stats({ count, price: money.format(stats.price.cm) }, { locale }),
				curve: stats.curve.map((c) => c.permanents + c.spells),
				cover: page.cover
			},
			await loadFonts(fetch)
		);
		cache.set(key, image);
		if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
	}
	return new Response(image as BodyInit, { headers });
};
