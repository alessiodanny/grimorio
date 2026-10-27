import { describe, expect, it } from 'vitest';
import { parse } from '#lib/query/parser';
import { compileQuery } from '#lib/query/compile';
import type { Node } from '#lib/query/ast';
import type { IndexedCard } from '#lib/query/types';
import { makeCard, makePrinting } from './fixtures';

const ast = (s: string): Node | null => {
	const r = parse(s);
	if (!r.ok) throw new Error(`parse failed: ${r.error.message}`);
	return r.ast;
};
const compile = (s: string) => compileQuery(ast(s));
const run = (s: string, cards: IndexedCard[]) => {
	const { query } = compile(s);
	return cards.filter((c) => query.predicate(c));
};

const land = makeCard({ name: 'Forest', typeNorm: 'basic land — forest' });
const bear = makeCard({ name: 'Grizzly Bears', typeNorm: 'creature — bear', cmc: 2 });
const elf = makeCard({ name: 'Llanowar Elves', typeNorm: 'creature — elf druid', cmc: 1 });
const bolt = makeCard({ name: 'Lightning Bolt', typeNorm: 'instant', cmc: 1 });

describe('compileQuery: logica', () => {
	it('and', () => {
		expect(run('t:creature mv>=2', [land, bear, elf, bolt])).toEqual([bear]);
	});
	it('or', () => {
		expect(run('t:land or t:instant', [land, bear, elf, bolt])).toEqual([land, bolt]);
	});
	it('not', () => {
		expect(run('t:creature -t:elf', [land, bear, elf, bolt])).toEqual([bear]);
	});
	it('solo negazione', () => {
		expect(run('-t:land', [land, bear])).toEqual([bear]);
	});
	it('parentesi', () => {
		expect(run('(t:land or t:instant) -bolt', [land, bear, bolt])).toEqual([land]);
	});
	it('exact', () => {
		expect(run('!"forest"', [land, bear])).toEqual([land]);
	});
	it('passa la stampa ai figli', () => {
		const a = makePrinting({ set: 'aaa' });
		const b = makePrinting({ set: 'bbb' });
		const card = makeCard({ printings: [a, b] });
		const { query } = compile('s:aaa t:creature or s:zzz');
		expect(query.predicate(card, a)).toBe(true);
		expect(query.predicate(card, b)).toBe(false);
	});
});

describe('compileQuery: modificatori', () => {
	it('imposta le opzioni e non filtra', () => {
		const { query, warnings } = compile('order:mv dir:desc unique:prints include:extras');
		expect(warnings).toEqual([]);
		expect(query).toMatchObject({
			order: 'mv',
			dir: 'desc',
			unique: 'prints',
			includeExtras: true
		});
		expect(run('order:mv dir:desc unique:prints include:extras', [land, bear])).toEqual([
			land,
			bear
		]);
	});
	it('valori predefiniti', () => {
		expect(compile('bolt').query).toMatchObject({
			order: 'name',
			dir: 'asc',
			unique: 'cards',
			includeExtras: false
		});
	});
	it('valori in maiuscolo e chiavi in maiuscolo', () => {
		expect(compile('ORDER:MV DIR:DESC').query).toMatchObject({ order: 'mv', dir: 'desc' });
	});
	it('valido anche sotto or e not', () => {
		const { query } = compile('t:land or order:mv -dir:desc');
		expect(query.order).toBe('mv');
		expect(query.dir).toBe('desc');
		expect(run('t:land or order:mv', [land, bear])).toEqual([land]);
	});
	it('valore non valido: warning e opzione invariata', () => {
		const { query, warnings } = compile('order:boh');
		expect(query.order).toBe('name');
		expect(warnings).toHaveLength(1);
		expect(warnings[0]).toMatchObject({ start: 0, end: 9 });
		expect(compile('dir:up').query.dir).toBe('asc');
		expect(compile('unique:x').query.unique).toBe('cards');
		expect(compile('include:tokens').query.includeExtras).toBe(false);
	});
	it('operatore non valido per un modificatore', () => {
		const { query, warnings } = compile('order>mv');
		expect(query.order).toBe('name');
		expect(warnings).toHaveLength(1);
	});
	it('accetta anche =', () => {
		expect(compile('order=mv').query.order).toBe('mv');
	});
	it('tutte le chiavi di ordinamento', () => {
		for (const k of [
			'name',
			'mv',
			'released',
			'edhrec',
			'rarity',
			'color',
			'power',
			'toughness',
			'set',
			'eur',
			'usd'
		]) {
			expect(compile(`order:${k}`).query.order).toBe(k);
		}
	});
});

describe('compileQuery: warning', () => {
	it('chiave sconosciuta con suggerimento, termine ignorato dentro and', () => {
		const { warnings } = compile('t:creature tpye:elf');
		expect(warnings).toHaveLength(1);
		expect(warnings[0].message).toContain('type');
		expect(warnings[0]).toMatchObject({ start: 11, end: 19 });
		expect(run('t:creature tpye:elf', [land, bear])).toEqual([bear]);
	});
	it('chiave sconosciuta senza suggerimento', () => {
		const { warnings } = compile('zzzzzzzz:elf');
		expect(warnings[0].message).toContain('zzzzzzzz');
		expect(warnings[0].message).not.toContain('Forse');
	});
	it('suggerisce anche i modificatori', () => {
		expect(compile('ordr:mv').warnings[0].message).toContain('order');
	});
	it('le chiavi interne non sono utilizzabili da un AST costruito a mano', () => {
		const node: Node = {
			kind: 'term',
			key: '__name',
			op: ':',
			value: { type: 'word', raw: 'bolt' },
			span: { start: 0, end: 11 }
		};
		const { warnings, query } = compileQuery(node);
		expect(warnings).toHaveLength(1);
		expect(warnings[0].message).toContain('Chiave sconosciuta');
		expect(query.nameTerms).toEqual([]);
	});
	it('ignorato dentro or: gli altri rami contano', () => {
		expect(run('t:land or tpye:elf', [land, bear])).toEqual([land]);
	});
	it('solo termini ignorati: corrisponde a tutto', () => {
		expect(run('tpye:elf', [land, bear])).toEqual([land, bear]);
		expect(run('-tpye:elf', [land, bear])).toEqual([land, bear]);
	});
	it('warning dell operatore', () => {
		const { warnings } = compile('t>creature');
		expect(warnings).toHaveLength(1);
		expect(warnings[0]).toMatchObject({ start: 0, end: 10 });
	});
	it('valore vuoto', () => {
		const { warnings } = compile('o:""');
		expect(warnings).toHaveLength(1);
		expect(warnings[0].message).toBe('Valore vuoto');
		expect(run('o:""', [land])).toEqual([land]);
	});
});

describe('compileQuery: extras', () => {
	const token = makeCard({ name: 'Goblin Token', isExtra: true });
	it('esclude gli extra per default', () => {
		expect(run('goblin', [token, bear])).toEqual([]);
		expect(run('t:creature', [token, bear])).toEqual([bear]);
		expect(run('-t:land', [token, bear])).toEqual([bear]);
	});
	it('include:extras li include', () => {
		expect(run('goblin include:extras', [token, bear])).toEqual([token]);
	});
	it('s:, a:, banned: e lang: non inglese li includono, anche negati (Scryfall)', () => {
		const art = makeCard({
			name: 'Cleric',
			isExtra: true,
			printings: [makePrinting({ set: 'tsoi', artistNorm: 'seb mckinnon', lang: 'ja' })],
			legalities: { legacy: 'banned' }
		});
		for (const q of ['s:tsoi', '-s:lea', 'a:mckinnon', 'banned:legacy', 'lang:ja'])
			expect(run(q, [art]), q).toEqual([art]);
		for (const q of ['cleric', 'lang:en', 'lang:any', 'r:common', 'f:legacy -t:land'])
			expect(run(q, [art]), q).toEqual([]);
		expect(compile('s:tsoi').query.includeExtras).toBe(true);
	});
	it('la query vuota esclude comunque gli extra', () => {
		const { query } = compileQuery(null);
		expect(query.predicate(token)).toBe(false);
		expect(query.predicate(bear)).toBe(true);
	});
});

describe('compileQuery: query vuota e nameTerms', () => {
	it('ast null', () => {
		const { query, warnings } = compileQuery(null);
		expect(query.isEmpty).toBe(true);
		expect(query.nameTerms).toEqual([]);
		expect(warnings).toEqual([]);
	});
	it('solo modificatori non è vuota', () => {
		expect(compile('order:mv').query.isEmpty).toBe(false);
	});
	it('nameTerms ignora i negati', () => {
		expect(compile('bolt -fire').query.nameTerms).toEqual(['bolt']);
	});
	it('nameTerms normalizzati, in ordine, anche sotto or', () => {
		expect(compile('Éclair or bolt t:instant').query.nameTerms).toEqual(['eclair', 'bolt']);
	});
	it('nameTerms: sotto un not annidato non contano', () => {
		expect(compile('-(a or b) c').query.nameTerms).toEqual(['c']);
	});
	it('nameTerms: i termini con chiave non contano', () => {
		expect(compile('t:elf o:bolt').query.nameTerms).toEqual([]);
	});
});

describe('compileQuery: printingLevel', () => {
	it('false with card-level operators only', () => {
		expect(compile('t:elf c:g mv<=2 -o:flying lightning').query.printingLevel).toBe(false);
	});
	it('true as soon as a printing-level operator is used, even negated or under or', () => {
		for (const q of ['s:lea', 'r:rare', 'a:guay', 'year<1995', 'lang:it', 'eur<1', 'usd>1'])
			expect(compile(q).query.printingLevel, q).toBe(true);
		expect(compile('t:elf (c:g or -r:common)').query.printingLevel).toBe(true);
	});
	it('an ignored printing-level term does not count', () => {
		expect(compile('r:nope t:elf').query.printingLevel).toBe(false);
	});
});

describe('compileQuery: cardPrefilter', () => {
	it('vale se nessun termine a livello di stampa è negato o con !=', () => {
		expect(compile('s:lea t:elf').query.cardPrefilter).toBe(true);
		expect(compile('(s:lea or r:rare) -t:elf').query.cardPrefilter).toBe(true);
		expect(compile('t:elf -r:common').query.cardPrefilter).toBe(false);
		expect(compile('-(s:lea t:elf)').query.cardPrefilter).toBe(false);
		expect(compile('s!=lea').query.cardPrefilter).toBe(false);
		expect(compile('t:elf').query.cardPrefilter).toBe(false);
	});
});

describe('compileQuery: ordine di valutazione', () => {
	it('in un and i termini economici vengono prima di o: (stesso risultato)', () => {
		// reading the faces throws: o: must not run once mv=3 has failed
		const broken = Object.defineProperty(makeCard({ cmc: 0 }), 'faces', {
			get: () => {
				throw new Error('o: evaluated');
			}
		});
		expect(compile('o:/draw/ mv=3').query.predicate(broken)).toBe(false);
		expect(compile('o:/draw/ or mv=0').query.predicate(broken)).toBe(true);
		const ok = makeCard({ cmc: 3, textNorm: 'draw a card' });
		expect(compile('o:draw mv=3').query.predicate(ok)).toBe(true);
	});
});
