import { describe, expect, it } from 'vitest';
import { diagnostics, highlight } from '#lib/ui/highlight.ts';

const classes = (q: string) =>
	highlight(q)
		.filter((s) => s.text.trim() !== '')
		.map((s) => s.cls);

describe('highlight', () => {
	it('colora chiavi, operatori, colori e numeri', () => {
		expect(classes('t:elf c:r mv>=3')).toEqual([
			'key',
			'op',
			'plain',
			'key',
			'op',
			'color',
			'key',
			'op',
			'num'
		]);
	});

	it('la concatenazione dei testi è la query', () => {
		for (const q of ['t:elf c:r mv>=3', '  a   b ', '(t:elf', '-"a b" or /x/ !bolt', '', 'c:']) {
			expect(
				highlight(q)
					.map((s) => s.text)
					.join('')
			).toBe(q);
		}
	});

	it('gli spazi tra i token sono plain', () => {
		expect(highlight('a  b')).toEqual([
			{ text: 'a', cls: 'plain' },
			{ text: '  ', cls: 'plain' },
			{ text: 'b', cls: 'plain' }
		]);
	});

	it('stringhe, regex, parentesi, or, negazione e !', () => {
		expect(highlight('-(o:"a b" or /x+/) !bolt').map((s) => [s.text, s.cls])).toEqual([
			['-', 'op'],
			['(', 'paren'],
			['o', 'key'],
			[':', 'op'],
			['"a b"', 'str'],
			[' ', 'plain'],
			['or', 'kw'],
			[' ', 'plain'],
			['/x+/', 'regex'],
			[')', 'paren'],
			[' ', 'plain'],
			['!', 'op'],
			['bolt', 'plain']
		]);
	});

	it('colori anche per identity e nomi; even/odd solo per mv', () => {
		expect(classes('id:wu color:red')).toEqual(['key', 'op', 'color', 'key', 'op', 'color']);
		expect(classes('mv:even t:odd')).toEqual(['key', 'op', 'num', 'key', 'op', 'plain']);
		expect(classes('pow>=2.5')).toEqual(['key', 'op', 'num']);
	});

	it('segna come error i token non chiusi', () => {
		expect(classes('(t:elf')).toContain('error');
		expect(classes('o:"abc')).toContain('error');
		expect(classes('a )')).toContain('error');
	});

	it('segna come error anche i token dove il parser fallisce', () => {
		expect(classes('t:')).toContain('error');
	});

	it('segna come warn i termini con un avviso di compilazione', () => {
		expect(classes('t:elf foo:bar')).toEqual(['key', 'op', 'plain', 'warn', 'warn', 'warn']);
	});

	it('error prevale su warn', () => {
		expect(classes('foo:bar (')).toContain('error');
		expect(classes('foo:bar (')).not.toContain('warn');
	});
});

describe('diagnostics', () => {
	it('query valida: nessun messaggio', () => {
		expect(diagnostics('t:elf')).toEqual({ error: null, warnings: [] });
	});
	it('errore di sintassi con posizione', () => {
		const d = diagnostics('(t:elf');
		expect(d.error?.start).toBe(0);
		expect(d.error?.message).toBeTruthy();
	});
	it('avvisi del compilatore', () => {
		const d = diagnostics('foo:bar');
		expect(d.error).toBeNull();
		expect(d.warnings).toHaveLength(1);
	});
});
