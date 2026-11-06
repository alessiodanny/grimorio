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
	let best = { k: 1, n: 2 };
	for (let n = 2; n <= 10; n++) {
		for (let k = 1; k < n; k++) {
			if (Math.abs(p - k / n) < Math.abs(p - best.k / best.n) - 1e-12) best = { k, n };
		}
	}
	return { kind: 'fraction', ...best };
}

/** A whole percentage; something that happens (or fails) now and then is never 0% (or 100%). */
export function percentLabel(p: number): string {
	if (p > 0 && p < 0.005) return '<1%';
	if (p < 1 && p >= 0.995) return '>99%';
	return `${Math.round(p * 100)}%`;
}
