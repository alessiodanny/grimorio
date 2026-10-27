import SYMBOL_FILES from './mana-symbols.json' with { type: 'json' };

/**
 * Un simbolo come `{2}{R}` o `{T}`: `file` è il suo SVG ufficiale in `static/symbols/`
 * (`pnpm symbols:refresh`), `null` se Scryfall non lo conosce e va mostrato come testo.
 */
export type ManaSymbol =
	| { kind: 'symbol'; text: string; file: string | null }
	/** Il `//` tra le due facce. */
	| { kind: 'sep' };

/** Un pezzo di testo delle regole: testo semplice o simbolo. */
export type RulesPart =
	{ kind: 'text'; text: string } | { kind: 'symbol'; text: string; file: string };

const FILES: Readonly<Record<string, string>> = SYMBOL_FILES;

/** Il file di `{w/u}`, `{W/U}`, ... (le carte usano le maiuscole, chi scrive non sempre). */
const fileOf = (text: string): string | null => FILES[text] ?? FILES[text.toUpperCase()] ?? null;

/** Legge un costo di mana come `{2}{R}` o `{1}{W} // {2}{U}` nei simboli da disegnare. */
export function parseManaCost(cost: string | null | undefined): ManaSymbol[] {
	if (!cost) return [];
	const symbols: ManaSymbol[] = [];
	for (const match of cost.matchAll(/\{[^{}]+\}|\/\//g)) {
		const [text] = match;
		symbols.push(text === '//' ? { kind: 'sep' } : { kind: 'symbol', text, file: fileOf(text) });
	}
	return symbols;
}

/** Divide il testo di una carta in testo e simboli; i `{...}` sconosciuti restano testo. */
export function parseRulesText(text: string | null | undefined): RulesPart[] {
	if (!text) return [];
	const parts: RulesPart[] = [];
	let last = 0;
	for (const match of text.matchAll(/\{[^{}]+\}/g)) {
		const file = fileOf(match[0]);
		if (!file) continue;
		if (match.index > last) parts.push({ kind: 'text', text: text.slice(last, match.index) });
		parts.push({ kind: 'symbol', text: match[0], file });
		last = match.index + match[0].length;
	}
	if (last < text.length) parts.push({ kind: 'text', text: text.slice(last) });
	return parts;
}
