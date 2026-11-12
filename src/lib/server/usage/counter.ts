/**
 * Usage numbers (spec fase 11): counts per day and metric, kept in memory and written to the database
 * in batches. Nothing about who asked is ever kept: no cookie, no IP, no path, only the section.
 */

export type Section =
	| 'home'
	| 'search'
	| 'card'
	| 'sets'
	| 'syntax'
	| 'deck'
	| 'decks'
	| 'community'
	| 'budget'
	| 'trial'
	| 'collection'
	| 'buy'
	| 'wishlist'
	| 'scan'
	| 'notifications'
	| 'feedback'
	| 'account'
	| 'privacy'
	| 'other';

/** The section of a page route, or null for what is not counted (API, owner pages, sign-in, files). */
export function sectionOf(routeId: string | null): Section | null {
	if (!routeId) return null;
	if (/^\/(api|admin|auth|login|logout)(\/|$)|^\/sitemap|^\/robots/.test(routeId)) return null;
	if (routeId === '/') return 'home';
	if (routeId === '/deck/[id]/budget') return 'budget';
	if (routeId === '/deck/[id]/prova') return 'trial';
	const first = routeId.split('/')[1];
	const known: Record<string, Section> = {
		search: 'search',
		card: 'card',
		sets: 'sets',
		syntax: 'syntax',
		deck: 'deck',
		decks: 'decks',
		community: 'community',
		collection: 'collection',
		buy: 'buy',
		wishlist: 'wishlist',
		scan: 'scan',
		notifications: 'notifications',
		feedback: 'feedback',
		account: 'account',
		privacy: 'privacy'
	};
	return known[first] ?? 'other';
}

/** Crawlers, link previews and tools: they count as `bots`, never as page views. */
const BOT_UA =
	/bot\b|bot\/|crawl|spider|slurp|preview|facebookexternalhit|embedly|whatsapp|telegram|discord|headless|lighthouse|curl|wget|python|httpclient|okhttp|go-http|node-fetch|axios/i;

export const isBot = (userAgent: string | null) => !userAgent || BOT_UA.test(userAgent);

export type UsageRow = { date: string; metric: string; count: number };

export interface UsageCounter {
	add(metric: string, now?: Date): void;
	/** Writes what was counted so far; on failure the counts stay for the next try. */
	flush(): Promise<void>;
	/** Counted and not written yet (tests). */
	pending(): UsageRow[];
}

export function createUsageCounter(write: (rows: UsageRow[]) => Promise<void>): UsageCounter {
	let counts = new Map<string, number>();
	let flushing: Promise<void> | null = null;
	const rowsOf = (map: Map<string, number>) =>
		[...map].map(([key, count]) => {
			const [date, metric] = key.split('\t');
			return { date, metric, count };
		});
	return {
		add(metric, now = new Date()) {
			const key = `${now.toISOString().slice(0, 10)}\t${metric}`;
			counts.set(key, (counts.get(key) ?? 0) + 1);
		},
		flush() {
			// one write at a time: a second call waits for the first, then writes what is left
			flushing = (flushing ?? Promise.resolve()).then(async () => {
				if (counts.size === 0) return;
				const batch = counts;
				counts = new Map();
				try {
					await write(rowsOf(batch));
				} catch (err) {
					for (const [key, n] of batch) counts.set(key, (counts.get(key) ?? 0) + n);
					throw err;
				}
			});
			const current = flushing;
			return current.finally(() => {
				if (flushing === current) flushing = null;
			});
		},
		pending: () => rowsOf(counts)
	};
}
