import { describe, expect, it } from 'vitest';
import { applyFilters, readFilters, type FilterState } from '#lib/ui/filters.ts';

const EMPTY: FilterState = {
	types: [],
	mvOp: null,
	mv: null,
	rarity: [],
	format: null,
	is: [],
	order: null,
	dir: null
};
const state = (patch: Partial<FilterState>): FilterState => ({ ...EMPTY, ...patch });

describe('readFilters', () => {
	it('legge i termini di primo livello che il pannello gestisce', () => {
		expect(readFilters('t:creature c:r mv<=3 f:modern')).toEqual(
			state({ types: ['creature'], mvOp: '<=', mv: 3, format: 'modern' })
		);
	});
	it('restituisce lo stato vuoto per una query senza filtri o vuota', () => {
		expect(readFilters('')).toEqual(EMPTY);
		expect(readFilters('bolt c:r o:"draw a card"')).toEqual(EMPTY);
	});
	it('accetta alias, maiuscole e `:` come uguale per il valore di mana', () => {
		expect(readFilters('TYPE:Creature T:instant cmc:2')).toEqual(
			state({ types: ['creature', 'instant'], mvOp: '=', mv: 2 })
		);
		expect(readFilters('manavalue>=4 format:Pauper')).toEqual(
			state({ mvOp: '>=', mv: 4, format: 'pauper' })
		);
		expect(readFilters('legal:vintage')).toEqual(state({ format: 'vintage' }));
	});
	it('legge un solo termine r: e il gruppo (r:a or r:b), anche con le abbreviazioni', () => {
		expect(readFilters('r:rare')).toEqual(state({ rarity: ['rare'] }));
		expect(readFilters('(r:common or rarity:uncommon)')).toEqual(
			state({ rarity: ['common', 'uncommon'] })
		);
		expect(readFilters('bolt (r:m or r:r)')).toEqual(state({ rarity: ['mythic', 'rare'] }));
	});
	it('legge is:, order: e dir:', () => {
		expect(readFilters('is:commander is:reserved order:usd dir:DESC')).toEqual(
			state({ is: ['commander', 'reserved'], order: 'usd', dir: 'desc' })
		);
	});
	it('ignora i termini dentro or, parentesi e negazioni', () => {
		expect(readFilters('(t:elf or t:goblin) -t:land -f:modern')).toEqual(EMPTY);
		expect(readFilters('t:creature or mv=3')).toEqual(EMPTY);
		expect(readFilters('(t:creature) (mv=3 f:modern)')).toEqual(EMPTY);
		expect(readFilters('(r:common) (r:rare or c:r)')).toEqual(EMPTY);
	});
	it('lascia stare i valori che il pannello non sa rappresentare', () => {
		expect(
			readFilters('t:elf mv>3 mv!=2 mv:even f:nonesiste is:nonesiste order:foo dir:up')
		).toEqual(EMPTY);
		expect(readFilters('t:"creature" mv="3"')).toEqual(EMPTY);
	});
	it('legge il primo termine per i valori singoli e unisce i tipi e is:', () => {
		expect(readFilters('f:modern f:legacy mv=2 mv>=5 r:rare r:mythic')).toEqual(
			state({ format: 'modern', mvOp: '=', mv: 2, rarity: ['rare'] })
		);
		expect(readFilters('t:creature t:creature is:dfc is:dfc')).toEqual(
			state({ types: ['creature'], is: ['dfc'] })
		);
	});
	it('restituisce lo stato vuoto se la query ha un errore di sintassi', () => {
		expect(readFilters('t:creature (mv<=3')).toEqual(EMPTY);
		expect(readFilters('t:creature )')).toEqual(EMPTY);
	});
});

describe('applyFilters', () => {
	it('aggiunge in fondo i termini dello stato, in ordine fisso', () => {
		expect(
			applyFilters('bolt c:r', state({ types: ['instant'], rarity: ['common', 'uncommon'] }))
		).toBe('bolt c:r t:instant (r:common or r:uncommon)');
		expect(
			applyFilters(
				'',
				state({
					order: 'usd',
					dir: 'desc',
					is: ['commander'],
					format: 'modern',
					rarity: ['rare'],
					mvOp: '>=',
					mv: 4,
					types: ['legendary', 'creature']
				})
			)
		).toBe('t:legendary t:creature mv>=4 r:rare f:modern is:commander order:usd dir:desc');
	});
	it('rimuove solo i termini di primo livello non negati', () => {
		expect(applyFilters('t:creature (t:elf or t:goblin) -t:land', state({}))).toBe(
			'(t:elf or t:goblin) -t:land'
		);
		expect(applyFilters('t:creature (t:elf) -t:land', state({}))).toBe('(t:elf) -t:land');
	});
	it('sostituisce i termini che cambiano e lascia al loro posto quelli che non cambiano', () => {
		expect(
			applyFilters(
				't:Creature mv<=3 bolt f:modern',
				state({ types: ['creature'], mvOp: '<=', mv: 3, format: 'legacy' })
			)
		).toBe('t:Creature mv<=3 bolt f:legacy');
		expect(applyFilters('mv=2 bolt t:elf', state({ mvOp: '>=', mv: 5 }))).toBe('bolt t:elf mv>=5');
	});
	it('non tocca testo libero, o:, c: e i termini nei gruppi', () => {
		const q = 'bolt o:"draw a card" c:r (t:elf or mv=1) -is:dfc !"Lightning Bolt"';
		expect(applyFilters(q, state({ types: ['land'] }))).toBe(`${q} t:land`);
		expect(applyFilters(`${q} t:land`, state({}))).toBe(q);
	});
	it('ripulisce gli spazi doppi alla rimozione', () => {
		expect(applyFilters('a t:creature b', state({}))).toBe('a b');
		expect(applyFilters('t:creature a', state({}))).toBe('a');
		expect(applyFilters('a t:creature', state({}))).toBe('a');
		expect(applyFilters('t:creature', state({}))).toBe('');
	});
	it('rimuove il gruppo di rarità con le sue parentesi', () => {
		expect(applyFilters('bolt (r:common or r:rare) c:r', state({}))).toBe('bolt c:r');
		expect(applyFilters('bolt (r:common or r:rare)', state({ rarity: ['mythic'] }))).toBe(
			'bolt r:mythic'
		);
	});
	it("scrive dir solo se c'è order", () => {
		expect(applyFilters('dir:desc', state({ dir: 'desc' }))).toBe('');
		expect(applyFilters('bolt', state({ order: 'mv' }))).toBe('bolt order:mv');
	});
	it('mette tra parentesi una query che è un or alla radice, per non cambiarne il senso', () => {
		expect(applyFilters('bolt or shock', state({ types: ['instant'] }))).toBe(
			'(bolt or shock) t:instant'
		);
		expect(applyFilters('bolt or shock', state({}))).toBe('bolt or shock');
		expect(readFilters(applyFilters('t:elf or shock', state({ mvOp: '=', mv: 1 })))).toEqual(
			state({ mvOp: '=', mv: 1 })
		);
	});
	it("riconosce il gruppo di rarità anche quando è l'intera query", () => {
		expect(applyFilters('(r:common or r:rare)', state({ types: ['land'] }))).toBe('t:land');
	});
	it('restituisce la query invariata se ha un errore di sintassi', () => {
		expect(applyFilters('t:creature (mv<=3', state({ types: ['land'] }))).toBe('t:creature (mv<=3');
		expect(applyFilters('t:creature )', state({}))).toBe('t:creature )');
	});
});

describe('round-trip', () => {
	const states: FilterState[] = [
		EMPTY,
		state({ types: ['creature', 'instant'] }),
		state({ mvOp: '<=', mv: 3, format: 'modern' }),
		state({ rarity: ['rare', 'mythic'], is: ['commander', 'reserved'] }),
		state({ rarity: ['uncommon'], order: 'edhrec' }),
		state({ order: 'usd', dir: 'desc', types: ['legendary'], mvOp: '=', mv: 0 }),
		state({
			types: ['artifact', 'battle'],
			mvOp: '>=',
			mv: 7,
			rarity: ['common', 'uncommon', 'rare', 'mythic'],
			format: 'pauper',
			is: ['dfc'],
			order: 'name',
			dir: 'asc'
		})
	];
	const bases = [
		'',
		'bolt',
		'bolt c:r o:"draw a card"',
		'-t:land (t:elf or mv=1)',
		'bolt or shock'
	];

	for (const base of bases) {
		it(`readFilters(applyFilters(q, s)) = s, partendo da "${base}"`, () => {
			for (const s of states) {
				expect(readFilters(applyFilters(base, s))).toEqual(s);
			}
		});
	}
	it('è idempotente e riparte da una query già riscritta', () => {
		for (const s of states) {
			const once = applyFilters('bolt t:elf mv>=2 order:mv', s);
			expect(applyFilters(once, s)).toBe(once);
			expect(readFilters(once)).toEqual(s);
		}
	});
});
