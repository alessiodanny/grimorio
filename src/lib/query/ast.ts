import type { Diagnostic } from './diagnostics.ts';

export type Span = { start: number; end: number };
export type Op = ':' | '=' | '!=' | '<' | '<=' | '>' | '>=';
/** `raw` è senza virgolette / slash. */
export type Value = { type: 'word' | 'string' | 'regex'; raw: string };
export type Node =
	| { kind: 'and'; children: Node[]; span: Span }
	| { kind: 'or'; children: Node[]; span: Span }
	| { kind: 'not'; child: Node; span: Span }
	/** `key` null = ricerca per nome. */
	| { kind: 'term'; key: string | null; op: Op; value: Value; span: Span; keySpan?: Span }
	| { kind: 'exact'; value: string; span: Span };
/** Errore di sintassi: codice, parametri e testo italiano (vedi diagnostics.ts) più la posizione. */
export type ParseError = Diagnostic & Span;
export type ParseResult = { ok: true; ast: Node | null } | { ok: false; error: ParseError };
export type TokenType =
	| 'key'
	| 'op'
	| 'word'
	| 'string'
	| 'regex'
	| 'lparen'
	| 'rparen'
	| 'or'
	| 'neg'
	| 'bang'
	| 'error';
export type Token = { type: TokenType; start: number; end: number; text: string };
