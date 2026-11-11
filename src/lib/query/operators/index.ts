import { levenshtein } from '../levenshtein.ts';
import type { OperatorDef } from '../types.ts';

const registry = new Map<string, OperatorDef>();

/** Registra un operatore sotto tutte le sue chiavi; una chiave già registrata lancia un errore. */
export function registerOperator(def: OperatorDef): void {
	const keys = def.keys.map((k) => k.toLowerCase());
	for (const [i, key] of keys.entries()) {
		if (registry.has(key) || keys.indexOf(key) !== i) {
			throw new Error(`Operatore già registrato per la chiave "${key}"`);
		}
	}
	for (const key of keys) registry.set(key, def);
}

export function findOperator(key: string): OperatorDef | undefined {
	return registry.get(key.toLowerCase());
}

export function knownKeys(): string[] {
	return [...registry.keys()];
}

/** La chiave più vicina (distanza ≤ 2, a parità la prima in `known`), altrimenti null. */
export function suggestKey(key: string, known: string[]): string | null {
	const target = key.toLowerCase();
	let best: string | null = null;
	let bestDistance = 3;
	for (const candidate of known) {
		const d = levenshtein(target, candidate.toLowerCase());
		if (d < bestDistance) {
			best = candidate;
			bestDistance = d;
		}
	}
	return best;
}
