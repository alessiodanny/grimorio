import { describe, expect, it } from 'vitest';
import { suggestAt } from '#lib/ui/suggest.ts';

/** Il caret è dove sta `|` nel testo (se manca, in fondo). */
function at(text: string) {
	const caret = text.includes('|') ? text.indexOf('|') : text.length;
	const q = text.replace('|', '');
	return { q, result: suggestAt(q, caret) };
}

describe('suggestAt: chiavi', () => {
	it('suggerisce le chiavi che iniziano con le lettere scritte, con i due punti', () => {
		const { result } = at('t');
		expect(result.kind).toBe('key');
		expect(result.items).toContain('t:');
		expect(result.items).toContain('type:');
		expect(result.items[0]).toBe('t:');
	});
	it('include i modificatori e non le chiavi interne', () => {
		expect(at('ord').result.items).toContain('order:');
		expect(at('inc').result.items).toContain('include:');
		expect(at('_').result.kind).not.toBe('key');
		for (const item of at('o').result.items) expect(item.startsWith('__')).toBe(false);
	});
	it('sostituisce la parola sotto il caret', () => {
		const { q, result } = at('c:r ty| o:x');
		expect(result.kind).toBe('key');
		expect(q.slice(result.replaceStart, result.replaceEnd)).toBe('ty');
		expect(result.items).toContain('type:');
	});
	it('funziona dopo la negazione', () => {
		const { q, result } = at('-ty');
		expect(result.kind).toBe('key');
		expect(q.slice(result.replaceStart, result.replaceEnd)).toBe('ty');
	});
	it('al massimo 10 voci', () => {
		expect(at('s').result.items.length).toBeLessThanOrEqual(10);
	});
	it('non suggerisce con il caret fuori da una parola', () => {
		expect(at('t:elf |').result.kind).toBeNull();
		expect(at('|t').result.kind).toBeNull();
	});
});

describe('suggestAt: valori', () => {
	const value = (text: string) => {
		const { q, result } = at(text);
		return { ...result, replaced: q.slice(result.replaceStart, result.replaceEnd) };
	};
	it('formati', () => {
		const r = value('f:mod');
		expect(r.kind).toBe('value');
		expect(r.items).toContain('modern');
		expect(r.replaced).toBe('mod');
		expect(value('banned:com').items).toContain('commander');
		expect(value('format:sta').items).toContain('standard');
	});
	it('colori, nomi italiani e gilde', () => {
		expect(value('c:az').items).toContain('azorius');
		expect(value('c:ros').items).toContain('rosso');
		expect(value('id:ra').items).toContain('rakdos');
		expect(value('c:inc').items).toContain('incolore');
		expect(value('color:ba').items).toContain('bant');
	});
	it('prima i prefissi, poi il resto', () => {
		const items = value('c:ar').items;
		expect(items).toEqual(
			[...items].sort((a, b) => Number(b.startsWith('ar')) - Number(a.startsWith('ar')))
		);
	});
	it('is:, order:, dir:, unique:, include:, rarità', () => {
		expect(value('is:com').items).toContain('commander');
		expect(value('order:e').items).toContain('edhrec');
		expect(value('dir:d').items).toEqual(['desc']);
		expect(value('unique:p').items).toEqual(['prints']);
		expect(value('include:e').items).toEqual(['extras']);
		expect(value('r:myt').items).toContain('mythic');
	});
	it('con = e dopo la negazione', () => {
		expect(value('-is:com').items).toContain('commander');
		expect(value('f=mod').items).toContain('modern');
	});
	it('valore ancora vuoto: propone i primi', () => {
		const r = value('f:');
		expect(r.kind).toBe('value');
		expect(r.items.length).toBeGreaterThan(0);
		expect(r.items.length).toBeLessThanOrEqual(10);
		expect(r.replaced).toBe('');
	});
	it('sostituisce solo il valore, lasciando il resto', () => {
		const { q, result } = at('t:elf f:mo|d c:r');
		expect(q.slice(result.replaceStart, result.replaceEnd)).toBe('mod');
	});
	it('non ripropone il valore già scritto per intero', () => {
		expect(value('f:vintage').items).toEqual([]);
	});
	it('chiavi senza elenco: nessuna voce', () => {
		const r = value('t:el');
		expect(r.kind).toBe('value');
		expect(r.items).toEqual([]);
	});
});

describe('suggestAt: nomi e casi senza suggerimenti', () => {
	it('testo semplice: nome', () => {
		const r = suggestAt('bolt', 4);
		expect(r.kind).toBe('name');
		expect(r.replaceStart).toBe(0);
		expect(r.replaceEnd).toBe(4);
	});
	it('più parole senza sintassi: nome', () => {
		expect(suggestAt('lightning bo', 12).kind).toBe('name');
	});
	it('una sola lettera che non è prefisso di una chiave non è un nome (troppo corta)', () => {
		expect(suggestAt('x', 1).kind).toBeNull();
	});
	it('caret dentro stringhe e regex: niente', () => {
		expect(at('o:"destroy tar|get"').result.kind).toBeNull();
		expect(at('o:/de|stroy/').result.kind).toBeNull();
		expect(at('"fire|"').result.kind).toBeNull();
	});
	it('query vuota: niente', () => {
		expect(suggestAt('', 0).kind).toBeNull();
	});
});
