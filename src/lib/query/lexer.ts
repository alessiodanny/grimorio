import type { Token, TokenType } from './ast.ts';

const OPERATORS = ['!=', '<=', '>=', ':', '=', '<', '>'];

const isSpace = (ch: string) => /\s/.test(ch);
const isLetter = (ch: string) => /[a-zA-Z]/.test(ch);

function matchOperator(input: string, i: number): string | null {
	for (const op of OPERATORS) if (input.startsWith(op, i)) return op;
	return null;
}

/** Fine di una stringa tra virgolette che inizia in `i`, o -1 se non chiusa. */
function scanString(input: string, i: number): number {
	let j = i + 1;
	while (j < input.length) {
		const ch = input[j];
		if (ch === '\\' && (input[j + 1] === '"' || input[j + 1] === '\\')) j += 2;
		else if (ch === '"') return j + 1;
		else j++;
	}
	return -1;
}

/** Fine di una regex tra slash che inizia in `i`, o -1 se non chiusa. */
function scanRegex(input: string, i: number): number {
	let j = i + 1;
	while (j < input.length) {
		const ch = input[j];
		if (ch === '\\') j += 2;
		else if (ch === '/') return j + 1;
		else j++;
	}
	return -1;
}

/**
 * Scompone la query in token con posizione. Non lancia mai: le parti non
 * chiuse (virgolette, slash, parentesi) diventano token `error`.
 */
export function tokenize(input: string): Token[] {
	const tokens: Token[] = [];
	const n = input.length;
	const push = (type: TokenType, start: number, end: number) =>
		tokens.push({ type, start, end, text: input.slice(start, end) });
	const scanWord = (from: number) => {
		let j = from;
		while (j < n && !isSpace(input[j]) && input[j] !== '(' && input[j] !== ')') j++;
		return j;
	};

	let i = 0;
	while (i < n) {
		const ch = input[i];
		if (isSpace(ch)) {
			i++;
			continue;
		}
		// Subito dopo un operatore o un `!` il testo è un valore, non una parola chiave.
		const prev = tokens[tokens.length - 1];
		const valueMode =
			prev !== undefined && prev.end === i && (prev.type === 'op' || prev.type === 'bang');

		if (ch === '(' || ch === ')') {
			push(ch === '(' ? 'lparen' : 'rparen', i, i + 1);
			i++;
		} else if (ch === '"' || ch === '/') {
			const end = ch === '"' ? scanString(input, i) : scanRegex(input, i);
			if (end < 0) {
				push('error', i, n);
				i = n;
			} else {
				push(ch === '"' ? 'string' : 'regex', i, end);
				i = end;
			}
		} else if (valueMode) {
			const end = scanWord(i);
			push('word', i, end);
			i = end;
		} else if (ch === '-') {
			const next = input[i + 1];
			const attached = next !== undefined && !isSpace(next) && next !== ')';
			push(attached ? 'neg' : 'error', i, i + 1);
			i++;
		} else if (ch === '!') {
			push('bang', i, i + 1);
			i++;
		} else {
			let j = i;
			if (isLetter(ch)) {
				while (j < n && isLetter(input[j])) j++;
				const op = matchOperator(input, j);
				if (op) {
					push('key', i, j);
					push('op', j, j + op.length);
					i = j + op.length;
					continue;
				}
			}
			const end = scanWord(i);
			push(input.slice(i, end).toLowerCase() === 'or' ? 'or' : 'word', i, end);
			i = end;
		}
	}

	// Parentesi senza la compagna diventano errori.
	const open: Token[] = [];
	for (const t of tokens) {
		if (t.type === 'lparen') open.push(t);
		else if (t.type === 'rparen') {
			if (open.length > 0) open.pop();
			else t.type = 'error';
		}
	}
	for (const t of open) t.type = 'error';

	return tokens;
}
