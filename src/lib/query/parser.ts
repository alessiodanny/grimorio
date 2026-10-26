import type { Node, Op, ParseError, ParseResult, Span, Token, Value } from './ast';
import { tokenize } from './lexer';

class SyntaxFailure {
	constructor(readonly error: ParseError) {}
}

const fail = (message: string, span: Span): never => {
	throw new SyntaxFailure({ message, start: span.start, end: span.end });
};

function errorToken(t: Token): never {
	switch (t.text[0]) {
		case '"':
			return fail('Stringa non chiusa', t);
		case '/':
			return fail('Regex non chiusa', t);
		case '(':
			return fail('Parentesi non chiusa', t);
		case ')':
			return fail('Parentesi chiusa in più', t);
		default:
			return fail("Manca il termine dopo '-'", t);
	}
}

function toValue(t: Token): Value {
	if (t.type === 'string') {
		return { type: 'string', raw: t.text.slice(1, -1).replace(/\\(["\\])/g, '$1') };
	}
	if (t.type === 'regex') return { type: 'regex', raw: t.text.slice(1, -1) };
	return { type: 'word', raw: t.text };
}

/** Il token subito dopo `after` (senza spazi), se può fare da valore; altrimenti lancia l'errore adatto. */
function adjacentValue(t: Token | undefined, after: Token, missing: Token, message: string): Token {
	if (t !== undefined && t.start === after.end) {
		if (t.type === 'word' || t.type === 'string' || t.type === 'regex') return t;
		if (t.type === 'error') return errorToken(t);
	}
	return fail(message, missing);
}

/** Profondità massima di parentesi e negazioni annidate: evita lo stack overflow. */
const MAX_DEPTH = 100;

class Parser {
	private pos = 0;
	private depth = 0;

	private enter(t: Token) {
		if (++this.depth > MAX_DEPTH) fail('Troppe parentesi annidate', t);
	}

	constructor(private readonly tokens: Token[]) {}

	parseQuery(): Node {
		const node = this.parseOr();
		const rest = this.tokens[this.pos];
		if (rest) fail('Espressione non valida', rest);
		return node;
	}

	private span(startIdx: number): Span {
		return { start: this.tokens[startIdx].start, end: this.tokens[this.pos - 1].end };
	}

	/** `or` è un operatore solo se ha qualcosa dopo; in coda (o prima di `)`) è una parola. */
	private isOrOperator(idx: number): boolean {
		const next = this.tokens[idx + 1];
		return this.tokens[idx].type === 'or' && next !== undefined && next.type !== 'rparen';
	}

	private parseOr(): Node {
		const startIdx = this.pos;
		const children = [this.parseAnd()];
		while (this.pos < this.tokens.length && this.isOrOperator(this.pos)) {
			this.pos++;
			children.push(this.parseAnd());
		}
		if (children.length === 1) return children[0];
		return { kind: 'or', children, span: this.span(startIdx) };
	}

	private parseAnd(): Node {
		const startIdx = this.pos;
		const children: Node[] = [];
		while (this.pos < this.tokens.length) {
			const t = this.tokens[this.pos];
			if (t.type === 'rparen') break;
			if (children.length > 0) {
				if (this.isOrOperator(this.pos)) break;
				// `and` esplicito: ignorato quando ha un operando dopo.
				const next = this.tokens[this.pos + 1];
				if (
					t.type === 'word' &&
					t.text.toLowerCase() === 'and' &&
					next !== undefined &&
					next.type !== 'rparen' &&
					next.type !== 'or'
				) {
					this.pos++;
					continue;
				}
			}
			children.push(this.parseUnary());
		}
		if (children.length === 0) {
			const t = this.tokens[this.pos];
			return fail('Espressione mancante', t ?? this.tokens[startIdx - 1]);
		}
		if (children.length === 1) return children[0];
		return { kind: 'and', children, span: this.span(startIdx) };
	}

	private parseUnary(): Node {
		const t = this.tokens[this.pos];
		if (t.type === 'neg') {
			const startIdx = this.pos++;
			this.enter(t);
			const child = this.parseUnary();
			this.depth--;
			return { kind: 'not', child, span: this.span(startIdx) };
		}
		return this.parsePrimary();
	}

	private parsePrimary(): Node {
		const startIdx = this.pos;
		const t = this.tokens[startIdx];
		switch (t.type) {
			case 'error':
				return errorToken(t);
			case 'lparen': {
				this.pos++;
				this.enter(t);
				const inner = this.parseOr();
				this.depth--;
				const close = this.tokens[this.pos];
				if (close?.type !== 'rparen') return fail('Parentesi non chiusa', t);
				this.pos++;
				return inner;
			}
			case 'rparen':
				return fail('Espressione mancante', t);
			case 'key': {
				const op = this.tokens[startIdx + 1];
				const value = adjacentValue(
					this.tokens[startIdx + 2],
					op,
					op,
					"Manca il valore dopo l'operatore"
				);
				this.pos += 3;
				return {
					kind: 'term',
					key: t.text,
					op: op.text as Op,
					value: toValue(value),
					span: { start: t.start, end: value.end },
					keySpan: { start: t.start, end: t.end }
				};
			}
			case 'bang': {
				const value = adjacentValue(this.tokens[startIdx + 1], t, t, "Manca il nome dopo '!'");
				this.pos += 2;
				return {
					kind: 'exact',
					value: toValue(value).raw,
					span: { start: t.start, end: value.end }
				};
			}
			default: {
				// parola, stringa, regex, o `or` fuori posto (che è una parola): ricerca per nome.
				this.pos++;
				return {
					kind: 'term',
					key: null,
					op: ':',
					value: toValue(t),
					span: { start: t.start, end: t.end }
				};
			}
		}
	}
}

export function parse(input: string): ParseResult {
	const tokens = tokenize(input);
	if (tokens.length === 0) return { ok: true, ast: null };
	try {
		return { ok: true, ast: new Parser(tokens).parseQuery() };
	} catch (e) {
		if (e instanceof SyntaxFailure) return { ok: false, error: e.error };
		throw e;
	}
}
