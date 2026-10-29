/**
 * Similarity of rules texts (spec fase 6 §5.2): TF-IDF over words and pairs of words, cosine. The
 * vectors of the whole index live in memory, so they are compact: term ids sorted, weights in a
 * Float32Array, normalized to length 1.
 */

export interface TextVector {
	ids: Uint32Array;
	weights: Float32Array;
}

const STOP_WORDS = new Set(
	'a an the of to and or its it this that your you their they is are be as at by for in on with'.split(
		' '
	)
);

/** Stand-in for the card's own name, so that cards that name themselves still look alike. */
export const SELF = 'cardname';

/** Words and pairs of words of a normalized rules text; `names` are the card's (normalized) names. */
export function tokenize(text: string, names: string[]): string[] {
	let plain = text;
	for (const name of names) if (name) plain = plain.split(name).join(SELF);
	const words = plain
		.replace(/[^a-z0-9+\-/{}\n ]/g, ' ')
		.split(/\s+/)
		.filter((w) => w && !STOP_WORDS.has(w));
	const tokens = [...words];
	for (let i = 0; i + 1 < words.length; i++) tokens.push(`${words[i]} ${words[i + 1]}`);
	return tokens;
}

/**
 * One vector per document. Terms found in a single document say nothing about similarity and are
 * left out, which also keeps the vocabulary small.
 */
export function buildVectors(docs: string[][]): TextVector[] {
	const df = new Map<string, number>();
	for (const doc of docs) for (const term of new Set(doc)) df.set(term, (df.get(term) ?? 0) + 1);
	const ids = new Map<string, number>();
	for (const [term, n] of df) if (n > 1) ids.set(term, ids.size);
	const idf = new Float64Array(ids.size);
	for (const [term, id] of ids) idf[id] = Math.log(docs.length / df.get(term)!);

	return docs.map((doc) => {
		const tf = new Map<number, number>();
		for (const term of doc) {
			const id = ids.get(term);
			if (id !== undefined) tf.set(id, (tf.get(id) ?? 0) + 1);
		}
		const entries = [...tf]
			.map(([id, n]) => [id, (1 + Math.log(n)) * idf[id]] as const)
			.filter(([, w]) => w > 0)
			.sort((a, b) => a[0] - b[0]);
		const norm = Math.sqrt(entries.reduce((s, [, w]) => s + w * w, 0)) || 1;
		return {
			ids: Uint32Array.from(entries, ([id]) => id),
			weights: Float32Array.from(entries, ([, w]) => w / norm)
		};
	});
}

/** Cosine of two normalized vectors, between 0 and 1. */
export function cosine(a: TextVector, b: TextVector): number {
	let sum = 0;
	let i = 0;
	let j = 0;
	while (i < a.ids.length && j < b.ids.length) {
		if (a.ids[i] === b.ids[j]) sum += a.weights[i++] * b.weights[j++];
		else if (a.ids[i] < b.ids[j]) i++;
		else j++;
	}
	return Math.min(1, sum);
}
