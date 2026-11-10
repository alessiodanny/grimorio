/**
 * The text of the daily push (spec fase 10 §7.2): one summary, «2 carte sotto la tua soglia, 1 ricerca
 * con carte nuove». The nightly step runs outside the app, so its few words live here, in Italian and
 * English (any other language gets English).
 */
const WORDS = {
	it: {
		wishlist: (n: number) => `${n} ${n === 1 ? 'carta' : 'carte'} sotto la tua soglia`,
		searches: (n: number) => `${n} ${n === 1 ? 'ricerca' : 'ricerche'} con carte nuove`
	},
	en: {
		wishlist: (n: number) => `${n} ${n === 1 ? 'card' : 'cards'} below your threshold`,
		searches: (n: number) => `${n} ${n === 1 ? 'search' : 'searches'} with new cards`
	}
};

export function pushText(
	locale: string,
	counts: { wishlist: number; searches: number }
): { title: string; body: string } {
	const words = locale === 'it' ? WORDS.it : WORDS.en;
	const parts = [
		...(counts.wishlist > 0 ? [words.wishlist(counts.wishlist)] : []),
		...(counts.searches > 0 ? [words.searches(counts.searches)] : [])
	];
	return { title: 'Tapped', body: parts.join(', ') };
}
