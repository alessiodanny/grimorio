/** Colore di un simbolo: i cinque colori, l'incolore `c` e il generico (numeri, X, ecc.). */
export type ManaColor = 'w' | 'u' | 'b' | 'r' | 'g' | 'c' | 'generic';

export type ManaSymbol =
	| { kind: 'circle'; fill: ManaColor; text: string }
	| { kind: 'diamond'; text: string }
	| { kind: 'hybrid'; left: ManaColor; right: ManaColor }
	/** Il `//` tra le due facce. */
	| { kind: 'sep' };

const COLORS = new Set(['W', 'U', 'B', 'R', 'G']);

const colorOf = (part: string): ManaColor =>
	COLORS.has(part) ? (part.toLowerCase() as ManaColor) : part === 'C' ? 'c' : 'generic';

function parseSymbol(inner: string): ManaSymbol {
	const parts = inner.toUpperCase().split('/');
	// {W/P}: mana pagabile con 2 punti vita, disegnato come il colore con una Φ.
	if (parts.length === 2 && parts[1] === 'P') {
		return { kind: 'circle', fill: colorOf(parts[0]), text: 'Φ' };
	}
	if (parts.length >= 2) {
		return { kind: 'hybrid', left: colorOf(parts[0]), right: colorOf(parts[1]) };
	}
	const [text] = parts;
	if (text === 'C') return { kind: 'diamond', text };
	return { kind: 'circle', fill: colorOf(text), text };
}

/** Legge un costo di mana come `{2}{R}` o `{1}{W} // {2}{U}` nei simboli da disegnare. */
export function parseManaCost(cost: string | null | undefined): ManaSymbol[] {
	if (!cost) return [];
	const symbols: ManaSymbol[] = [];
	for (const match of cost.matchAll(/\{([^{}]+)\}|\/\//g)) {
		symbols.push(match[1] === undefined ? { kind: 'sep' } : parseSymbol(match[1]));
	}
	return symbols;
}
