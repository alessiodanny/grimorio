/**
 * CSV of the collection apps (spec fase 4 §7.3), read by hand: RFC 4180 quoting (`""` inside quotes, line
 * breaks inside quoted fields), a leading BOM, Excel's `sep=X` first line, and `,`, `;` or tab as the
 * delimiter (chosen from the header when there is no `sep=`).
 */

export interface Csv {
	header: string[];
	/** Data rows, padded to the header's length; blank rows are dropped. `lines[i]` is the file line of `rows[i]`. */
	rows: string[][];
	lines: number[];
}

const DELIMITERS = [',', ';', '\t'] as const;

/** The delimiter that splits the header line in the most fields (quotes respected). */
function guessDelimiter(firstLine: string): string {
	let best: string = ',';
	let bestCount = -1;
	for (const d of DELIMITERS) {
		let count = 0;
		let quoted = false;
		for (const ch of firstLine) {
			if (ch === '"') quoted = !quoted;
			else if (ch === d && !quoted) count++;
		}
		if (count > bestCount) {
			best = d;
			bestCount = count;
		}
	}
	return best;
}

export function parseCsv(input: string): Csv {
	let text = input.replace(/^\uFEFF/, '');
	let lineOffset = 0;
	let delimiter: string | undefined;
	const sep = /^sep=(.)\r?\n/i.exec(text);
	if (sep) {
		delimiter = sep[1];
		text = text.slice(sep[0].length);
		lineOffset = 1;
	}
	delimiter ??= guessDelimiter(text.split(/\r?\n/, 1)[0] ?? '');

	const records: Array<{ fields: string[]; line: number }> = [];
	let field = '';
	let fields: string[] = [];
	let quoted = false;
	let line = 1 + lineOffset;
	let recordLine = line;
	const endField = () => {
		fields.push(field);
		field = '';
	};
	const endRecord = () => {
		endField();
		records.push({ fields, line: recordLine });
		fields = [];
	};

	for (let i = 0; i < text.length; i++) {
		const ch = text[i];
		if (quoted) {
			if (ch === '"') {
				if (text[i + 1] === '"') {
					field += '"';
					i++;
				} else quoted = false;
			} else {
				if (ch === '\n') line++;
				field += ch;
			}
		} else if (ch === '"' && field === '') quoted = true;
		else if (ch === delimiter) endField();
		else if (ch === '\r' && text[i + 1] === '\n') continue;
		else if (ch === '\n' || ch === '\r') {
			endRecord();
			line++;
			recordLine = line;
		} else field += ch;
	}
	if (field !== '' || fields.length > 0) endRecord();

	const nonBlank = records.filter((r) => r.fields.some((f) => f.trim() !== ''));
	const [head, ...data] = nonBlank;
	const header = (head?.fields ?? []).map((h) => h.trim());
	return {
		header,
		rows: data.map((r) =>
			header.length > r.fields.length
				? [...r.fields, ...Array(header.length - r.fields.length).fill('')]
				: r.fields
		),
		lines: data.map((r) => r.line)
	};
}
