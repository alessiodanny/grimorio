import { isCJK, normalize } from '../../query/normalize.ts';

export interface TrigramIndex {
	/** Nomi (maiuscole originali) simili a `queryNorm`, per similarità decrescente e poi per nome. */
	similar(queryNorm: string, limit: number, minSim: number): string[];
}

/** Insieme dei trigrammi di un testo già normalizzato, con padding di due spazi per lato. */
function trigramsOf(norm: string): Set<string> {
	const padded = `  ${norm}  `;
	const set = new Set<string>();
	for (let i = 0; i + 3 <= padded.length; i++) set.add(padded.slice(i, i + 3));
	return set;
}

/**
 * Indice a trigrammi sui nomi in alfabeto non CJK (i nomi CJK non hanno un fuzzy sensato).
 * Similarità = Jaccard degli insiemi di trigrammi; i candidati vengono dall'indice invertito
 * trigramma → nomi, quindi una ricerca tocca solo i nomi che condividono almeno un trigramma.
 */
export function buildTrigrams(names: string[]): TrigramIndex {
	const unique = [...new Set(names)].filter((name) => name !== '' && !isCJK(name));
	const sizes: number[] = [];
	const postings = new Map<string, number[]>();
	unique.forEach((name, id) => {
		const grams = trigramsOf(normalize(name));
		sizes.push(grams.size);
		for (const gram of grams) {
			const list = postings.get(gram);
			if (list) list.push(id);
			else postings.set(gram, [id]);
		}
	});

	return {
		similar(queryNorm, limit, minSim) {
			if (queryNorm === '' || limit <= 0) return [];
			const grams = trigramsOf(queryNorm);
			const shared = new Map<number, number>();
			for (const gram of grams) {
				for (const id of postings.get(gram) ?? []) shared.set(id, (shared.get(id) ?? 0) + 1);
			}
			const hits: { name: string; sim: number }[] = [];
			for (const [id, common] of shared) {
				const sim = common / (grams.size + sizes[id] - common);
				if (sim >= minSim) hits.push({ name: unique[id], sim });
			}
			hits.sort((a, b) => b.sim - a.sim || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
			return hits.slice(0, limit).map((hit) => hit.name);
		}
	};
}
