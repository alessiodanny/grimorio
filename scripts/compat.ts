/**
 * Refreshes the Scryfall compatibility fixtures (spec §10).
 *
 *   SCRYFALL_CONTACT=<email or url> node scripts/compat.ts      (pnpm compat:refresh)
 *
 * For every query in tests/compat/queries.txt (one per line; blank lines and lines starting
 * with `#` are skipped) it follows all the pages of `/cards/search?unique=cards` and writes
 * tests/compat/fixtures/<n>.json = { query, oracleIds } (n = 1-based query number, ids sorted).
 * A 404 from Scryfall means "no cards found": an empty set.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createScryfallSource } from '../src/lib/server/scryfall/client.ts';

const API = 'https://api.scryfall.com';
const COMPAT = new URL('../tests/compat/', import.meta.url);
const FIXTURES = new URL('fixtures/', COMPAT);
/** /cards/search allows 2 requests per second. */
const MIN_INTERVAL_MS = 550;
/** Every compat query must stay within three Scryfall pages. */
const MAX_CARDS = 525;

interface SearchPage {
	total_cards: number;
	has_more: boolean;
	next_page?: string;
	warnings?: string[];
	data: Array<{ oracle_id?: string; card_faces?: Array<{ oracle_id?: string }> }>;
}

interface CompatFixture {
	query: string;
	oracleIds: string[];
}

const contact = process.env.SCRYFALL_CONTACT;
if (!contact) {
	console.error('SCRYFALL_CONTACT is not set: Scryfall requires a contact in the User-Agent.');
	process.exit(1);
}
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const scryfall = createScryfallSource({ contact, version, minIntervalMs: MIN_INTERVAL_MS });

const queries = readFileSync(new URL('queries.txt', COMPAT), 'utf8')
	.split('\n')
	.map((line) => line.trim())
	.filter((line) => line !== '' && !line.startsWith('#'));

/**
 * All the oracle ids returned for `q`, or null when Scryfall answers 404 (no cards).
 * A 400 (every term ignored) comes back as a warning: the query must be fixed.
 */
async function oracleIdsOf(q: string): Promise<{ ids: string[]; warnings: string[] } | null> {
	const ids = new Set<string>();
	const warnings = new Set<string>();
	let url: string | undefined = `${API}/cards/search?unique=cards&q=${encodeURIComponent(q)}`;
	while (url) {
		let page: SearchPage;
		try {
			page = await scryfall.getJson<SearchPage>(url);
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			if (/: 404 /.test(message)) return null;
			if (/: 400 /.test(message)) return { ids: [], warnings: [message] };
			throw err;
		}
		for (const w of page.warnings ?? []) warnings.add(w);
		for (const card of page.data) {
			// Reversible cards carry the oracle id on their faces only.
			const id = card.oracle_id ?? card.card_faces?.[0]?.oracle_id;
			if (id) ids.add(id);
		}
		url = page.has_more ? page.next_page : undefined;
	}
	return { ids: [...ids].sort(), warnings: [...warnings] };
}

rmSync(FIXTURES, { recursive: true, force: true });
mkdirSync(FIXTURES, { recursive: true });

let problems = 0;
for (const [i, query] of queries.entries()) {
	const n = i + 1;
	const found = await oracleIdsOf(query);
	const oracleIds = found?.ids ?? [];
	const fixture: CompatFixture = { query, oracleIds };
	writeFileSync(new URL(`${n}.json`, FIXTURES), JSON.stringify(fixture, null, '\t') + '\n');

	const notes = [...(found?.warnings ?? [])];
	if (!found) notes.push('404: no cards');
	if (oracleIds.length > MAX_CARDS) notes.push(`more than ${MAX_CARDS} cards`);
	if (found?.warnings.length || oracleIds.length > MAX_CARDS) problems++;
	console.log(
		`${n}\t${oracleIds.length}\t${query}${notes.length ? `\t[${notes.join('; ')}]` : ''}`
	);
}

console.log(`${readdirSync(FIXTURES).length} fixtures written, ${problems} queries with problems`);
process.exit(problems > 0 ? 1 : 0);
