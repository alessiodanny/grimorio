/**
 * Regenerates the committed Scryfall fixtures.
 *
 *   SCRYFALL_CONTACT=<email or url> node scripts/fixtures.ts mini bench
 *
 * mini  -> tests/fixtures/mini/*   (50 cards, at most 8 printings each, bulk-file format)
 * bench -> tests/fixtures/bench-2000.json   (first 2000 paper cards, by name)
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createScryfallSource } from '../src/lib/server/scryfall/client.ts';

type Card = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const API = 'https://api.scryfall.com';
const FIXTURES = new URL('../tests/fixtures/', import.meta.url);
const UPDATED_AT = '2026-10-01T09:00:00.000+00:00';
const MAX_PRINTINGS = 8;

const NAMES = [
	'Lightning Bolt',
	'Fire // Ice',
	'Delver of Secrets',
	'Bonecrusher Giant',
	'Sol Ring',
	"Atraxa, Praetors' Voice",
	'Baleful Strix',
	'Ornithopter',
	'Black Lotus',
	'Forest',
	'Counterspell',
	'Llanowar Elves',
	'Birds of Paradise',
	'Swords to Plowshares',
	'Giant Growth',
	'Dark Ritual',
	'Serra Angel',
	'Shivan Dragon',
	'Jace, the Mind Sculptor',
	"Elspeth, Sun's Champion",
	'Nicol Bolas, Dragon-God',
	'Tarmogoyf',
	'Wrath of God',
	'Brainstorm',
	'Brazen Borrower',
	'Huntmaster of the Fells',
	"Jace, Vryn's Prodigy",
	'Valki, God of Lies',
	'Bruna, the Fading Light',
	'The Eldest Reborn',
	'Wear // Tear',
	'Invasion of Zendikar',
	'Mox Opal',
	"Umezawa's Jitte",
	'Rhystic Study',
	'Sheoldred, the Apocalypse',
	'Ragavan, Nimble Pilferer',
	'Lotus Petal',
	'Cryptic Command',
	'Snapcaster Mage',
	'Mana Crypt',
	'Craterhoof Behemoth',
	'Hallowed Fountain',
	'Command Tower',
	'Island',
	'Swamp',
	'Wurmcoil Engine',
	'Dockside Extortionist',
	'Colossal Dreadmaw',
	'Goblin' // a token: see resolveOracle()
];
if (new Set(NAMES).size !== 50)
	throw new Error(`expected 50 distinct names, got ${new Set(NAMES).size}`);

const contact = process.env.SCRYFALL_CONTACT;
if (!contact) throw new Error('SCRYFALL_CONTACT is not set');
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
// Scryfall limits /cards/search, /cards/named and friends to 2 requests per second.
const scry = createScryfallSource({ contact, version, minIntervalMs: 550, retryBaseMs: 5000 });
const enc = encodeURIComponent;

/** Follows `next_page` and returns every `data` item (up to `limit`). */
async function listAll(url: string, limit = Infinity): Promise<Card[]> {
	const out: Card[] = [];
	for (let next: string | undefined = url; next && out.length < limit;) {
		const page: { data: Card[]; has_more: boolean; next_page?: string } = await scry.getJson(next);
		out.push(...page.data);
		next = page.has_more ? page.next_page : undefined;
	}
	return out.slice(0, limit);
}

/** One JSON array, one card per line: compact, yet reviewable in diffs. */
function writeArray(file: string, items: unknown[]) {
	const url = new URL(file, FIXTURES);
	mkdirSync(new URL('./', url), { recursive: true });
	writeFileSync(url, `[\n${items.map((i) => JSON.stringify(i)).join(',\n')}\n]\n`);
	console.log(`${file}: ${items.length} entries`);
}

async function resolveOracle(name: string): Promise<Card> {
	if (name === 'Goblin') {
		const tokens = await listAll(
			`${API}/cards/search?q=${enc('t:token name:goblin')}&unique=cards`
		);
		const token = tokens.find((c) => c.name === 'Goblin');
		if (!token) throw new Error('no Goblin token found');
		return token;
	}
	return scry.getJson(`${API}/cards/named?exact=${enc(name)}`);
}

const newest = (a: Card, b: Card) =>
	b.released_at.localeCompare(a.released_at) || a.id.localeCompare(b.id);

/** Newest en, it, ja, ko printing (when they exist), then the newest of the rest. */
function pickPrintings(all: Card[]): Card[] {
	const sorted = [...all].sort(newest);
	const kept: Card[] = [];
	for (const lang of ['en', 'it', 'ja', 'ko']) {
		const p = sorted.find((c) => c.lang === lang);
		if (p) kept.push(p);
	}
	for (const p of sorted) {
		if (kept.length >= MAX_PRINTINGS) break;
		if (!kept.includes(p)) kept.push(p);
	}
	return kept.sort(newest);
}

async function mini() {
	const oracle: Card[] = [];
	const printings: Card[] = [];
	const rulings: Card[] = [];
	for (const name of NAMES) {
		const card = await resolveOracle(name);
		const all = await listAll(
			`${API}/cards/search?q=${enc(`oracleid:${card.oracle_id}`)}&unique=prints&include_multilingual=true&include_extras=true`
		);
		const kept = pickPrintings(all);
		const { data } = await scry.getJson<{ data: Card[] }>(`${API}/cards/${card.id}/rulings`);
		oracle.push(card);
		printings.push(...kept);
		rulings.push(...data);
		console.log(`${name}: ${kept.length}/${all.length} printings, ${data.length} rulings`);
	}

	const bolt = printings.filter((p) => p.name === 'Lightning Bolt');
	if (!bolt.some((p) => p.lang === 'it' && p.printed_name === 'Fulmine'))
		throw new Error('no Fulmine');
	if (!bolt.some((p) => p.lang === 'ja' && p.printed_name === '稲妻')) throw new Error('no 稲妻');

	const codes = new Set(printings.map((p) => p.set));
	const allSets = (await scry.getSets()) as Card[];
	const sets = allSets.filter((s) => codes.has(s.code));
	const missing = [...codes].filter((c) => !sets.some((s) => s.code === c));
	if (missing.length) throw new Error(`sets not found: ${missing.join(', ')}`);

	writeArray('mini/oracle_cards.json', oracle);
	writeArray('mini/all_cards.json', printings);
	writeArray('mini/rulings.json', rulings);
	writeArray('mini/sets.json', sets);
	writeArray(
		'mini/bulk-data.json',
		(['oracle_cards', 'all_cards', 'rulings'] as const).map((type) => ({
			object: 'bulk_data',
			type,
			name: type,
			content_type: 'application/json',
			content_encoding: 'utf-8',
			download_uri: `${type}.json`,
			updated_at: UPDATED_AT
		}))
	);
}

async function bench() {
	const cards = await listAll(`${API}/cards/search?q=${enc('game:paper')}&order=name`, 2000);
	if (cards.length < 2000) throw new Error(`only ${cards.length} cards`);
	writeArray('bench-2000.json', cards);
}

const targets = process.argv.slice(2);
if (targets.length === 0 || targets.some((t) => t !== 'mini' && t !== 'bench')) {
	throw new Error('usage: node scripts/fixtures.ts mini|bench ...');
}
if (targets.includes('mini')) await mini();
if (targets.includes('bench')) await bench();
