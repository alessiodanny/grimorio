import type { Node } from '#lib/query/ast.ts';
import { B, G, R, U, W, parseColorValue } from '#lib/query/colors.ts';

export type AccentKey =
	| 'neutral'
	| 'w'
	| 'u'
	| 'b'
	| 'r'
	| 'g'
	| 'wu'
	| 'ub'
	| 'br'
	| 'rg'
	| 'gw'
	| 'wb'
	| 'ur'
	| 'bg'
	| 'rw'
	| 'gu'
	| 'gold'
	| 'colorless';

/**
 * Colori d'accento della specifica §8.4 (contrasto ≥ 3:1 su #141417, verificato dai test).
 * Unica differenza dalla tabella: `br` è #A4424C invece di #A3404A, che dava 2.97:1.
 */
export const ACCENTS: Record<AccentKey, string> = {
	neutral: '#888780',
	w: '#E8DFC4',
	u: '#378ADD',
	b: '#9A7FA3',
	r: '#E24B4A',
	g: '#639922',
	wu: '#9CC3E8',
	ub: '#7F77DD',
	br: '#A4424C',
	rg: '#D85A30',
	gw: '#A8C46A',
	wb: '#C9C3B6',
	ur: '#C0559A',
	bg: '#7A7A3A',
	rw: '#E07A3F',
	gu: '#1D9E75',
	gold: '#EF9F27',
	colorless: '#B4B2A9'
};

const SINGLE: Record<number, AccentKey> = { [W]: 'w', [U]: 'u', [B]: 'b', [R]: 'r', [G]: 'g' };

const PAIR: Record<number, AccentKey> = {
	[W | U]: 'wu',
	[U | B]: 'ub',
	[B | R]: 'br',
	[R | G]: 'rg',
	[G | W]: 'gw',
	[W | B]: 'wb',
	[U | R]: 'ur',
	[B | G]: 'bg',
	[R | W]: 'rw',
	[G | U]: 'gu'
};

const COLOR_KEYS = new Set(['c', 'color', 'id', 'identity']);

function bitCount(mask: number): number {
	let count = 0;
	for (let rest = mask; rest; rest &= rest - 1) count++;
	return count;
}

/** Accenti dei termini colore non negati dell'albero (con ripetizioni). */
function collect(node: Node, out: AccentKey[]): void {
	switch (node.kind) {
		case 'and':
		case 'or':
			for (const child of node.children) collect(child, out);
			return;
		case 'term': {
			if (node.key === null || !COLOR_KEYS.has(node.key.toLowerCase())) return;
			const color = parseColorValue(node.value.raw);
			if (!color) return;
			if (color.kind === 'colorless') out.push('colorless');
			else if (color.kind === 'multicolor') out.push('gold');
			else {
				const bits = bitCount(color.mask);
				out.push(
					bits === 0
						? 'colorless'
						: bits === 1
							? SINGLE[color.mask]
							: bits === 2
								? PAIR[color.mask]
								: 'gold'
				);
			}
			return;
		}
		default:
			// `not` (i termini negati non contano), `exact`
			return;
	}
}

/**
 * Accento di una query: un solo colore distinto nei termini `c`/`color`/`id`/`identity`
 * non negati dà quel colore, altrimenti (nessuno, o più di uno) il neutro.
 */
export function accentFor(ast: Node | null): AccentKey {
	if (!ast) return 'neutral';
	const found: AccentKey[] = [];
	collect(ast, found);
	const distinct = new Set(found);
	return distinct.size === 1 ? [...distinct][0] : 'neutral';
}
