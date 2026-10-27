import type { ParseError } from '#lib/query/ast.ts';
import { compileQuery, type Warning } from '#lib/query/compile.ts';
import { tokenize } from '#lib/query/lexer.ts';
import { parse } from '#lib/query/parser.ts';

export type HlSpan = {
	text: string;
	cls:
		'key' | 'op' | 'color' | 'num' | 'str' | 'regex' | 'paren' | 'kw' | 'plain' | 'error' | 'warn';
};

export type Diagnostics = { error: ParseError | null; warnings: Warning[] };

/** Errore di sintassi (se la query non si legge) o avvisi del compilatore (se si legge). */
export function diagnostics(q: string): Diagnostics {
	const result = parse(q);
	if (!result.ok) return { error: result.error, warnings: [] };
	return { error: null, warnings: compileQuery(result.ast).warnings };
}

const COLOR_KEYS = new Set(['c', 'color', 'id', 'identity']);
const MV_KEYS = new Set(['mv', 'cmc', 'manavalue']);
const NUMBER = /^\d+(\.\d+)?$/;

const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) =>
	a.start < b.end && b.start < a.end;

/**
 * Divide la query in parti da colorare. Gli spazi tra i token sono `plain`,
 * così il testo di tutte le parti messo insieme è la query. Un termine con un avviso del
 * compilatore è `warn`; un token non chiuso, o dove il parser si ferma, è `error`.
 */
export function highlight(q: string): HlSpan[] {
	const tokens = tokenize(q);
	const { error, warnings } = diagnostics(q);
	const spans: HlSpan[] = [];
	let pos = 0;

	for (let i = 0; i < tokens.length; i++) {
		const t = tokens[i];
		if (t.start > pos) spans.push({ text: q.slice(pos, t.start), cls: 'plain' });
		pos = t.end;

		let cls: HlSpan['cls'] = 'plain';
		switch (t.type) {
			case 'key':
				cls = 'key';
				break;
			case 'op':
			case 'neg':
			case 'bang':
				cls = 'op';
				break;
			case 'string':
				cls = 'str';
				break;
			case 'regex':
				cls = 'regex';
				break;
			case 'lparen':
			case 'rparen':
				cls = 'paren';
				break;
			case 'or':
				cls = 'kw';
				break;
			case 'error':
				cls = 'error';
				break;
			case 'word': {
				const op = tokens[i - 1];
				const key = tokens[i - 2];
				if (op?.type === 'op' && op.end === t.start && key?.type === 'key') {
					const name = key.text.toLowerCase();
					if (COLOR_KEYS.has(name)) cls = 'color';
					else if (NUMBER.test(t.text)) cls = 'num';
					else if (MV_KEYS.has(name) && /^(even|odd)$/i.test(t.text)) cls = 'num';
				}
				break;
			}
		}

		if (cls !== 'error') {
			if (error && overlaps(t, error)) cls = 'error';
			else if (warnings.some((w) => overlaps(t, w))) cls = 'warn';
		}
		spans.push({ text: t.text, cls });
	}
	if (pos < q.length) spans.push({ text: q.slice(pos), cls: 'plain' });
	return spans;
}
