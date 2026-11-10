/**
 * Probabilities in number and in words (spec fase 10 §6.3): «75% (3 mani su 4)». The words are the
 * nearest simple fraction, so they never sound more precise than 10,000 games are.
 */
export type Odds =
	{ kind: 'never' | 'always' | 'rare' | 'almost' } | { kind: 'fraction'; k: number; n: number };

export function oddsOf(p: number): Odds {
	if (p <= 0) return { kind: 'never' };
	if (p >= 1) return { kind: 'always' };
	if (p < 0.05) return { kind: 'rare' };
	if (p > 0.95) return { kind: 'almost' };
	// halves to tenths, and 1 in 20: below 7.5% «1 in 10» would double the rate
	const candidates = [{ k: 1, n: 20 }];
	for (let n = 2; n <= 10; n++) for (let k = 1; k < n; k++) candidates.push({ k, n });
	let best = { k: 1, n: 2 };
	for (const c of candidates) {
		const better = Math.abs(p - c.k / c.n) < Math.abs(p - best.k / best.n) - 1e-12;
		const tie = Math.abs(Math.abs(p - c.k / c.n) - Math.abs(p - best.k / best.n)) <= 1e-12;
		if (better || (tie && c.n < best.n)) best = c;
	}
	return { kind: 'fraction', ...best };
}

/** A whole percentage; something that happens (or fails) now and then is never 0% (or 100%). */
export function percentLabel(p: number): string {
	if (p > 0 && p < 0.005) return '<1%';
	if (p < 1 && p >= 0.995) return '>99%';
	return `${Math.round(p * 100)}%`;
}
