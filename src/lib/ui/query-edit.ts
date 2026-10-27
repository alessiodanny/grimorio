import type { Node, Span, Token } from '#lib/query/ast.ts';
import { tokenize } from '#lib/query/lexer.ts';
import { parse } from '#lib/query/parser.ts';

/**
 * Modifiche testuali alla query che ne lasciano intatto il senso: i pallini mana e il pannello dei filtri
 * tolgono e aggiungono termini per posizione, senza riscrivere il resto.
 */

type Range = { start: number; end: number };

function leafSpans(node: Node | null, out: Span[] = []): Span[] {
	if (!node) return out;
	if (node.kind === 'and' || node.kind === 'or') node.children.forEach((c) => leafSpans(c, out));
	else if (node.kind === 'not') leafSpans(node.child, out);
	else out.push(node.span);
	return out;
}

const isAnd = (t: Token) => t.type === 'word' && t.text.toLowerCase() === 'and';
const isAndOr = (t: Token) => t.type === 'or' || isAnd(t);

/** I token `and`/`or` che fanno da connettivo (non quelli che il parser prende come parola da cercare nel nome). */
function connectives(tokens: Token[], ast: Node | null): Token[] {
	const leaves = leafSpans(ast);
	return tokens.filter(
		(t) => isAndOr(t) && !leaves.some((leaf) => t.start >= leaf.start && t.end <= leaf.end)
	);
}

/** Le parentesi che avvolgono esattamente `node` (da `(` a `)`), se ci sono. */
export function enclosingParens(tokens: Token[], node: Node): Range | null {
	const first = tokens.findIndex((token) => token.start >= node.span.start);
	if (first < 1 || tokens[first - 1].type !== 'lparen') return null;
	let depth = 0;
	for (let i = first - 1; i < tokens.length; i++) {
		if (tokens[i].type === 'lparen') depth++;
		else if (tokens[i].type === 'rparen' && --depth === 0) {
			if (tokens[i - 1].end !== node.span.end) return null;
			return { start: tokens[first - 1].start, end: tokens[i].end };
		}
	}
	return null;
}

/** Toglie `[start, end)` dalla query e ripulisce gli spazi (e le parentesi) rimasti attorno. */
function removeRange(q: string, start: number, end: number): string {
	let before = q.slice(0, start);
	let after = q.slice(end);
	if (/^\s/.test(after) && (before === '' || /(\s|\()$/.test(before))) after = after.trimStart();
	if (/\s$/.test(before) && (after === '' || after.startsWith(')'))) before = before.trimEnd();
	return before + after;
}

/**
 * Toglie gli intervalli dalla query. Un `and`/`or` che resterebbe appeso (all'inizio, in fondo, dopo `(`,
 * prima di `)`) o doppio per via della rimozione si toglie con loro: `t:elf and x` → `x`, non `and x`.
 * Con due connettivi vicini resta l'`or` (il termine tolto stava in un `and` più stretto).
 */
export function removeRanges(q: string, ranges: Range[]): string {
	const parsed = parse(q);
	const tokens = tokenize(q);
	const conns = new Set(parsed.ok ? connectives(tokens, parsed.ast) : []);
	const gone: Range[] = [...ranges];
	const isGone = (t: Token) => gone.some((r) => t.start >= r.start && t.end <= r.end);

	let changed = true;
	while (changed) {
		changed = false;
		for (const c of conns) {
			if (isGone(c)) continue;
			const i = tokens.indexOf(c);
			const touched =
				(i > 0 && isGone(tokens[i - 1])) || (i < tokens.length - 1 && isGone(tokens[i + 1]));
			if (!touched) continue;
			let p = i - 1;
			while (p >= 0 && isGone(tokens[p])) p--;
			let n = i + 1;
			while (n < tokens.length && isGone(tokens[n])) n++;
			const prev = tokens.at(p);
			const next = tokens.at(n);
			const dangling =
				p < 0 || n >= tokens.length || prev?.type === 'lparen' || next?.type === 'rparen';
			let victim: Token | null = null;
			if (dangling) victim = c;
			else if (prev && conns.has(prev)) victim = isAnd(prev) && !isAnd(c) ? prev : c;
			if (victim) {
				gone.push({ start: victim.start, end: victim.end });
				changed = true;
			}
		}
	}
	return gone.sort((a, b) => b.start - a.start).reduce((s, r) => removeRange(s, r.start, r.end), q);
}

/**
 * Aggiunge termini in fondo alla query senza cambiarne il senso:
 * - un `or` alla radice si mette tra parentesi (l'AND lega più dell'OR): `(a or b) t:x`;
 * - un `and`/`or` finale che il parser prende come parola (`bolt or`) resta in coda, i termini vanno prima.
 */
export function appendTerms(q: string, terms: string[]): string {
	if (terms.length === 0) return q;
	const added = terms.join(' ');
	const parsed = parse(q);
	if (!parsed.ok || !parsed.ast) return `${q.trim()} ${added}`.trim();
	const tokens = tokenize(q);
	if (parsed.ast.kind === 'or' && !enclosingParens(tokens, parsed.ast)) {
		return `(${q.trim()}) ${added}`;
	}
	const leaves = leafSpans(parsed.ast);
	const isBareWord = (t: Token) =>
		isAndOr(t) && leaves.some((leaf) => leaf.start === t.start && leaf.end === t.end);
	let i = tokens.length;
	while (i > 0 && isBareWord(tokens[i - 1])) i--;
	if (i === tokens.length) return `${q.trim()} ${added}`;
	return [q.slice(0, tokens[i].start).trim(), added, q.slice(tokens[i].start).trim()]
		.filter(Boolean)
		.join(' ');
}
