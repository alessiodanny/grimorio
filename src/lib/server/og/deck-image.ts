/**
 * The social preview of a public deck (spec fase 12 §5): a 1200×630 JPEG. `satori` lays the deck out
 * as SVG with the text already as paths (no fonts on the server), `@resvg/resvg-wasm` draws it and
 * `jpeg-js` encodes it (a PNG with the cover art is ~570 KB, past what WhatsApp previews take).
 * WebAssembly and plain JavaScript, no native code: production node_modules are installed on the
 * build's own architecture and run on Arm.
 */
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import jpeg from 'jpeg-js';
import satori from 'satori';

export const OG_SIZE = { width: 1200, height: 630 } as const;

export interface DeckImageData {
	name: string;
	/** «Deck Modern di Danny», already translated. */
	subtitle: string;
	/** Colour identity, letters in WUBRG order. */
	identity: string;
	/** «60 carte · 85,40 €», already formatted. */
	stats: string;
	/** Non-land cards by mana value, index 7 is "7+". */
	curve: number[];
	/** `art_crop` image of the cover card, or null. */
	cover: string | null;
}

/** The site's mana colours (app.css). */
const MANA: Record<string, string> = {
	W: '#e8dfc4',
	U: '#378add',
	B: '#9a7fa3',
	R: '#e24b4a',
	G: '#639922',
	C: '#b4b2a9'
};
const BG = '#141417';
const TEXT = '#f1efe8';
const TEXT_2 = '#b4b2a9';
const SERIES = '#3987e5';

type Element = { type: string; props: Record<string, unknown> };
const el = (type: string, style: Record<string, unknown>, children?: unknown): Element => ({
	type,
	props: { style, children }
});

/** The layout (§5): the cover on the left, the deck's facts on the right. */
export function deckLayout(data: DeckImageData, cover: string | null): Element {
	const peak = Math.max(1, ...data.curve);
	const left = cover
		? {
				type: 'img',
				props: {
					src: cover,
					width: 520,
					height: OG_SIZE.height,
					style: { width: 520, height: OG_SIZE.height, objectFit: 'cover' }
				}
			}
		: el('div', { width: 520, height: OG_SIZE.height, backgroundColor: '#1e1e22' });
	const pips = (data.identity || 'C')
		.split('')
		.map((c) =>
			el('div', { width: 40, height: 40, borderRadius: 20, backgroundColor: MANA[c] ?? MANA.C })
		);
	const curve = el(
		'div',
		{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 120 },
		data.curve.map((n, i) =>
			el('div', { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }, [
				el('div', {
					width: 34,
					height: Math.max(4, Math.round((n / peak) * 90)),
					backgroundColor: SERIES,
					borderTopLeftRadius: 4,
					borderTopRightRadius: 4,
					opacity: n === 0 ? 0.25 : 1
				}),
				el('div', { fontSize: 20, color: TEXT_2 }, i === 7 ? '7+' : String(i))
			])
		)
	);
	return el(
		'div',
		{
			width: OG_SIZE.width,
			height: OG_SIZE.height,
			display: 'flex',
			backgroundColor: BG,
			fontFamily: 'Inter'
		},
		[
			left,
			el(
				'div',
				{
					display: 'flex',
					flexDirection: 'column',
					justifyContent: 'space-between',
					width: OG_SIZE.width - 520,
					padding: '48px 56px'
				},
				[
					el('div', { display: 'flex', flexDirection: 'column', gap: 14 }, [
						el(
							'div',
							{
								fontSize: data.name.length > 28 ? 46 : 58,
								fontWeight: 700,
								color: TEXT,
								lineHeight: 1.1,
								lineClamp: 2,
								display: 'block'
							},
							data.name
						),
						el('div', { fontSize: 28, color: TEXT_2 }, data.subtitle),
						el('div', { display: 'flex', gap: 10, marginTop: 6 }, pips),
						el('div', { fontSize: 30, color: TEXT, marginTop: 4 }, data.stats)
					]),
					el('div', { display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }, [
						curve,
						el('div', { fontSize: 34, fontWeight: 700, color: TEXT }, 'Tapped')
					])
				]
			)
		]
	);
}

let wasm: Promise<void> | undefined;
function ensureWasm(): Promise<void> {
	wasm ??= (async () => {
		const require = createRequire(import.meta.url);
		await initWasm(await readFile(require.resolve('@resvg/resvg-wasm/index_bg.wasm')));
	})();
	return wasm;
}

/** The cover as a data URI: satori must not fetch on its own, and a missing image is just no image. */
async function inlineImage(url: string | null, fetcher: typeof fetch): Promise<string | null> {
	if (!url) return null;
	try {
		// Scryfall refuses the default user agent of HTTP libraries
		const response = await fetcher(url, {
			headers: { 'User-Agent': 'Tapped/1.0 (+https://tappedmtg.com)', Accept: 'image/*' },
			signal: AbortSignal.timeout(4000)
		});
		if (!response.ok) return null;
		const type = response.headers.get('content-type') ?? 'image/jpeg';
		const bytes = Buffer.from(await response.arrayBuffer());
		return `data:${type};base64,${bytes.toString('base64')}`;
	} catch {
		return null;
	}
}

export interface Fonts {
	regular: ArrayBuffer;
	bold: ArrayBuffer;
}

/** The JPEG of a deck's preview. */
export async function renderDeckImage(
	data: DeckImageData,
	fonts: Fonts,
	fetcher: typeof fetch = fetch
): Promise<Uint8Array> {
	const [, cover] = await Promise.all([ensureWasm(), inlineImage(data.cover, fetcher)]);
	const svg = await satori(deckLayout(data, cover) as never, {
		...OG_SIZE,
		fonts: [
			{ name: 'Inter', data: fonts.regular, weight: 400, style: 'normal' },
			{ name: 'Inter', data: fonts.bold, weight: 700, style: 'normal' }
		]
	});
	const image = new Resvg(svg, { fitTo: { mode: 'width', value: OG_SIZE.width } }).render();
	const { data: bytes } = jpeg.encode(
		{ data: Buffer.from(image.pixels), width: image.width, height: image.height },
		85
	);
	image.free();
	return new Uint8Array(bytes);
}
