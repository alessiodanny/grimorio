import { describe, expect, it } from 'vitest';
import { activePips, togglePip } from '#lib/ui/pips.ts';

describe('togglePip', () => {
	it('aggiunge c:<lettera> in fondo se manca il termine', () => {
		expect(togglePip('t:elf', 'r')).toBe('t:elf c:r');
		expect(togglePip('', 'w')).toBe('c:w');
		expect(togglePip('t:elf ', 'g')).toBe('t:elf c:g');
	});
	it('aggiunge una lettera al termine in ordine WUBRG', () => {
		expect(togglePip('t:elf c:r', 'g')).toBe('t:elf c:rg');
		expect(togglePip('c:g', 'w')).toBe('c:wg');
		expect(togglePip('c:wg', 'b')).toBe('c:wbg');
	});
	it('toglie una lettera dal termine', () => {
		expect(togglePip('t:elf c:rg', 'r')).toBe('t:elf c:g');
	});
	it('toglie il termine quando resta vuoto', () => {
		expect(togglePip('t:elf c:r', 'r')).toBe('t:elf');
		expect(togglePip('c:r t:elf', 'r')).toBe('t:elf');
		expect(togglePip('a c:r b', 'r')).toBe('a b');
		expect(togglePip('c:r', 'r')).toBe('');
		expect(togglePip('(c:r t:elf)', 'r')).toBe('(t:elf)');
	});
	it('c e m sostituiscono il valore', () => {
		expect(togglePip('c:rg', 'c')).toBe('c:c');
		expect(togglePip('c:rg', 'm')).toBe('c:m');
		expect(togglePip('t:elf', 'c')).toBe('t:elf c:c');
	});
	it('c e m cliccati di nuovo tolgono il termine', () => {
		expect(togglePip('t:elf c:c', 'c')).toBe('t:elf');
		expect(togglePip('t:elf c:m', 'm')).toBe('t:elf');
	});
	it('un colore sostituisce c o m', () => {
		expect(togglePip('c:c', 'r')).toBe('c:r');
		expect(togglePip('c:m', 'g')).toBe('c:g');
	});
	it('usa il primo termine c:/color: non negato', () => {
		expect(togglePip('-c:r color:u t:elf', 'g')).toBe('-c:r color:ug t:elf');
		expect(togglePip('-c:r', 'g')).toBe('-c:r c:g');
	});
	it('ignora id: e gli altri operatori', () => {
		expect(togglePip('id:r', 'g')).toBe('id:r c:g');
		expect(togglePip('c>=r', 'g')).toBe('c>=r c:g');
	});
	it('riempie un c: ancora senza valore', () => {
		expect(togglePip('t:elf c:', 'u')).toBe('t:elf c:u');
	});
	it('legge i valori con nome', () => {
		expect(togglePip('c:azorius', 'b')).toBe('c:wub');
	});
	it('non cambia il resto della query', () => {
		expect(togglePip('o:"a  b" c:r  t:elf', 'g')).toBe('o:"a  b" c:rg  t:elf');
	});
});

describe('activePips', () => {
	it('legge le lettere', () => {
		expect(activePips('c:rg')).toEqual(new Set(['r', 'g']));
		expect(activePips('t:elf color:WU')).toEqual(new Set(['w', 'u']));
	});
	it('c e m', () => {
		expect(activePips('c:c')).toEqual(new Set(['c']));
		expect(activePips('c:m')).toEqual(new Set(['m']));
		expect(activePips('c:colorless')).toEqual(new Set(['c']));
	});
	it('nomi di gilde e colori', () => {
		expect(activePips('c:azorius')).toEqual(new Set(['w', 'u']));
		expect(activePips('c:red')).toEqual(new Set(['r']));
	});
	it('nessun termine, termine negato o non valido', () => {
		expect(activePips('t:elf')).toEqual(new Set());
		expect(activePips('-c:r')).toEqual(new Set());
		expect(activePips('c:xyz')).toEqual(new Set());
		expect(activePips('c:')).toEqual(new Set());
	});
	it('legge lo stesso termine di togglePip', () => {
		expect(activePips('-c:r c:g')).toEqual(new Set(['g']));
	});
});

describe('togglePip: il senso del resto della query', () => {
	it('toglie un and che resterebbe appeso', () => {
		expect(togglePip('c:r and x', 'r')).toBe('x');
		expect(togglePip('x and c:r', 'r')).toBe('x');
		expect(togglePip('(a or b) and c:r', 'r')).toBe('(a or b)');
		expect(togglePip('x and c:r and y', 'r')).toBe('x and y');
		expect(togglePip('(x and c:r) y', 'r')).toBe('(x) y');
	});
	it('aggiunge prima di un or/and finale che è una parola, e protegge un or alla radice', () => {
		expect(togglePip('bolt or', 'r')).toBe('bolt c:r or');
		expect(togglePip('bolt and', 'r')).toBe('bolt c:r and');
		expect(togglePip('bolt or shock', 'r')).toBe('(bolt or shock) c:r');
	});
});
