/**
 * Random numbers for the trial hand (spec fase 10 §6.2, §6.3): the hand shuffled by hand uses
 * `crypto.getRandomValues`; the simulation uses a generator with a seed, so the same seed gives the
 * same statistics.
 */
import type { Rng } from './types.ts';

/** mulberry32: small, fast, and good enough to shuffle cards. */
export function seeded(seed: number): Rng {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Numbers from `crypto.getRandomValues`, drawn in blocks. */
export function cryptoRng(): Rng {
	const block = new Uint32Array(64);
	let next = block.length;
	return () => {
		if (next === block.length) {
			crypto.getRandomValues(block);
			next = 0;
		}
		return block[next++] / 4294967296;
	};
}

/** A seed for `seeded`, from `crypto.getRandomValues`. */
export const newSeed = (): number => crypto.getRandomValues(new Uint32Array(1))[0];

/** Fisher–Yates, in place. */
export function shuffle<T>(items: T[], rng: Rng): T[] {
	for (let i = items.length - 1; i > 0; i--) {
		const j = Math.floor(rng() * (i + 1));
		[items[i], items[j]] = [items[j], items[i]];
	}
	return items;
}
