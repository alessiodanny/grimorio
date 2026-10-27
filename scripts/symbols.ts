/**
 * Downloads the official mana and card symbols from Scryfall (`/symbology`).
 *
 *   SCRYFALL_CONTACT=<email or url> node scripts/symbols.ts      (pnpm symbols:refresh)
 *
 * Writes static/symbols/<name>.svg (served as /symbols/<name>.svg) and
 * src/lib/ui/mana-symbols.json = { "{W}": "W.svg", "{T}": "T.svg", ... }, the map the UI uses to
 * draw `{...}` in mana costs and rules text.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createScryfallSource } from '../src/lib/server/scryfall/client.ts';

const API = 'https://api.scryfall.com';
const OUT_DIR = new URL('../static/symbols/', import.meta.url);
const MAP_FILE = new URL('../src/lib/ui/mana-symbols.json', import.meta.url);

interface CardSymbol {
	symbol: string;
	svg_uri?: string;
}

const contact = process.env.SCRYFALL_CONTACT;
if (!contact) {
	console.error('SCRYFALL_CONTACT is not set: Scryfall requires a contact in the User-Agent.');
	process.exit(1);
}
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const scryfall = createScryfallSource({ contact, version });

const { data } = await scryfall.getJson<{ data: CardSymbol[] }>(`${API}/symbology`);

rmSync(OUT_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR, { recursive: true });

const map: Record<string, string> = {};
for (const { symbol, svg_uri } of data) {
	if (!svg_uri) continue;
	const name = new URL(svg_uri).pathname.split('/').pop() ?? '';
	if (!/^[\w-]+\.svg$/.test(name)) throw new Error(`Unexpected symbol file name: ${svg_uri}`);
	const path = new URL(name, OUT_DIR);
	await scryfall.download(svg_uri, path.pathname);
	// Served from our origin: an SVG opened directly could run scripts.
	if (/<script|\son\w+=/i.test(readFileSync(path, 'utf8'))) {
		throw new Error(`Refusing ${svg_uri}: it contains scripts or event handlers`);
	}
	map[symbol] = name;
}

writeFileSync(MAP_FILE, JSON.stringify(map, null, '\t') + '\n');
console.log(`${Object.keys(map).length} symbols written to static/symbols/`);
