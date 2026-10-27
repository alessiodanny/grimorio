import { describe, expect, it } from 'vitest';
import '#lib/query/operators/all';
import { findOperator } from '#lib/query/operators';
import { foldRegexLiterals, nameMatchLang, requiredLiteral } from '#lib/query/operators/text';
import { addGrams, GRAM_WORDS } from '#lib/query/grams';
import { normalize } from '#lib/query/normalize';
import type { Op, Value } from '#lib/query/ast';
import type { CardFace, IndexedCard, Localized, Predicate } from '#lib/query/types';
import { makeCard, makeFace, makePrinting } from './fixtures';

function word(raw: string): Value {
	return { type: 'word', raw };
}
function str(raw: string): Value {
	return { type: 'string', raw };
}
function regex(raw: string): Value {
	return { type: 'regex', raw };
}
function compile(key: string, value: Value, op: Op = ':'): Predicate {
	const out = findOperator(key)!.compile(op, value);
	if ('warning' in out) throw new Error(`warning: ${out.warning.message}`);
	return out;
}
function warning(key: string, value: Value, op: Op = ':'): string {
	const out = findOperator(key)!.compile(op, value);
	if (typeof out === 'function') throw new Error('expected a warning');
	return out.warning.message;
}
function face(name: string, typeLine: string, text: string): CardFace {
	return makeFace({ name, typeLine, text });
}
function loc(lang: string, name: string, typeLine: string, text: string): Localized {
	return {
		lang,
		name,
		nameNorm: normalize(name),
		typeNorm: normalize(typeLine),
		textNorm: normalize(text),
		typeLine,
		text
	};
}

const bolt = makeCard({
	name: 'Lightning Bolt',
	typeNorm: 'instant',
	textNorm: 'lightning bolt deals 3 damage to any target.',
	localized: [
		loc('it', 'Fulmine', 'Istantaneo', 'Fulmine infligge 3 danni a qualsiasi bersaglio.'),
		loc('ja', '稲妻', 'インスタント', '稲妻はそれに3点のダメージを与える。')
	]
});
const fireIce = makeCard({
	name: 'Fire // Ice',
	typeNorm: 'instant // instant',
	textNorm:
		'fire deals 2 damage divided as you choose among one or two targets.\ntap target permanent. draw a card.',
	faces: [
		face('Fire', 'Instant', 'Fire deals 2 damage divided as you choose among one or two targets.'),
		face('Ice', 'Instant', 'Tap target permanent.\nDraw a card.')
	]
});
const goblin = makeCard({
	name: 'Goblin Guide',
	typeNorm: 'creature — goblin scout',
	textNorm: 'haste',
	keywordsNorm: ['haste', 'flying'],
	localized: [loc('it', 'Guida Goblin', 'Creatura — Goblin Esploratore', 'Rapidità')]
});
const mana = makeCard({
	name: 'Llanowar Elves',
	typeNorm: 'creature — elf druid',
	textNorm: '{t}: add {g}.\nsecond line',
	localized: [loc('it', 'Elfi di Llanowar', 'Creatura — Elfo Druido', '{T}: Aggiungi {G}.')]
});

describe('name (__name)', () => {
	it('trova per sottostringa inglese', () => {
		const p = compile('__name', word('bolt'));
		expect(p(bolt)).toBe(true);
		expect(p(goblin)).toBe(false);
	});
	it('normalizza il valore (maiuscole, accenti)', () => {
		expect(compile('__name', word('BÓLT'))(bolt)).toBe(true);
	});
	it('trova per nome localizzato', () => {
		expect(compile('__name', word('fulmine'))(bolt)).toBe(true);
		expect(compile('__name', word('稲妻'))(bolt)).toBe(true);
		expect(compile('__name', word('稲妻'))(goblin)).toBe(false);
	});
	it('trova per nome di faccia', () => {
		const p = compile('__name', word('ice'));
		expect(p(fireIce)).toBe(true);
		expect(compile('__name', word('fire'))(fireIce)).toBe(true);
	});
	it('!= nega', () => {
		const p = compile('__name', word('bolt'), '!=');
		expect(p(bolt)).toBe(false);
		expect(p(goblin)).toBe(true);
	});
	it('operatori di confronto -> warning', () => {
		expect(warning('__name', word('bolt'), '>')).toBe('Operatore non valido per __name');
	});
	it('nameMatchLang', () => {
		expect(nameMatchLang(bolt, 'fulmine')).toBe('it');
		expect(nameMatchLang(bolt, '稲妻')).toBe('ja');
		expect(nameMatchLang(bolt, 'bolt')).toBe('en');
		expect(nameMatchLang(fireIce, 'ice')).toBe('en');
		expect(nameMatchLang(bolt, 'zzz')).toBeNull();
	});
});

describe('exact (__exact)', () => {
	it('solo nome completo', () => {
		const p = compile('__exact', word('lightning bolt'));
		expect(p(bolt)).toBe(true);
		expect(compile('__exact', word('bolt'))(bolt)).toBe(false);
	});
	it('nome di singola faccia', () => {
		expect(compile('__exact', word('ice'))(fireIce)).toBe(true);
		expect(compile('__exact', word('fire // ice'))(fireIce)).toBe(true);
		expect(compile('__exact', word('ic'))(fireIce)).toBe(false);
	});
	it('nome localizzato completo', () => {
		expect(compile('__exact', word('fulmine'))(bolt)).toBe(true);
		expect(compile('__exact', word('fulmin'))(bolt)).toBe(false);
		expect(compile('__exact', word('稲妻'))(bolt)).toBe(true);
	});
	it('!= nega', () => {
		expect(compile('__exact', word('lightning bolt'), '!=')(bolt)).toBe(false);
	});
});

describe('oracle (o:)', () => {
	it('sottostringa nel testo, anche solo sulla seconda faccia', () => {
		const p = compile('o', str('draw a card'));
		expect(p(fireIce)).toBe(true);
		expect(p(bolt)).toBe(false);
		expect(findOperator('oracle')).toBe(findOperator('o'));
	});
	it('~ diventa il nome normalizzato', () => {
		const p = compile('o', str('~ deals 3'));
		expect(p(bolt)).toBe(true);
		expect(p(goblin)).toBe(false);
	});
	it('~ usa il nome della faccia corrente', () => {
		expect(compile('o', str('~ deals 2'))(fireIce)).toBe(true);
		expect(compile('o', str('~ deals 3'))(fireIce)).toBe(false);
	});
	it('~ vale anche "this <tipo>" e il nome breve, come Scryfall', () => {
		const verdict = makeCard({
			name: 'Supreme Verdict',
			faces: [face('Supreme Verdict', 'Sorcery', "This spell can't be countered.")]
		});
		const petal = makeCard({
			name: 'Lotus Petal',
			faces: [face('Lotus Petal', 'Artifact', '{T}, Sacrifice this artifact: Add one mana.')]
		});
		const isao = makeCard({
			name: 'Isao, Enlightened Bushi',
			faces: [face('Isao, Enlightened Bushi', 'Legendary Creature', "Isao can't be countered.")]
		});
		const turn = makeCard({
			faces: [face('Test Card', 'Sorcery', "Spells can't be countered this turn.")]
		});
		expect(compile('o', str("~ can't be countered"))(verdict)).toBe(true);
		expect(compile('o', str('sacrifice ~:'))(petal)).toBe(true);
		expect(compile('o', str("~ can't be countered"))(isao)).toBe(true);
		expect(compile('o', str('countered ~'))(turn)).toBe(false);
	});
	it('~ funziona sui testi localizzati', () => {
		expect(compile('o', str('~ infligge 3'))(bolt)).toBe(true);
	});
	it('multilingua senza ~', () => {
		expect(compile('o', str('infligge 3'))(bolt)).toBe(true);
		expect(compile('o', str('infligge 4'))(bolt)).toBe(false);
	});
	it('regex su testo multilinea', () => {
		const p = compile('o', regex('^\\{t\\}: add'));
		expect(p(mana)).toBe(true);
		expect(compile('o', regex('^second line'))(mana)).toBe(true);
		expect(compile('o', regex('^add'))(mana)).toBe(false);
	});
	it('regex case-insensitive', () => {
		expect(compile('o', regex('DEALS \\d'))(bolt)).toBe(true);
	});
	it('regex sui testi localizzati', () => {
		expect(compile('o', regex('^fulmine infligge'))(bolt)).toBe(true);
	});
	it('regex con accenti e legature: si confrontano col testo normalizzato', () => {
		const citta = makeCard({
			faces: [face('Test', 'Sorcery', 'Ogni città è tua. Æther, café, can’t stop.')],
			localized: [loc('fr', 'Essai', 'Rituel', 'Créez un jeton.')]
		});
		expect(compile('o', regex('città'))(citta)).toBe(true);
		expect(compile('o', regex('é'))(citta)).toBe(true);
		expect(compile('o', regex('caf[éè],'))(citta)).toBe(true);
		expect(
			compile('o', regex('^æther'))(makeCard({ faces: [face('T', 'Sorcery', 'Æther surge')] }))
		).toBe(true);
		expect(compile('o', regex('can’t'))(citta)).toBe(true);
		expect(compile('o', regex("can't"))(citta)).toBe(true);
		expect(compile('o', regex('^créez'))(citta)).toBe(true);
		expect(compile('o', regex('cittá x'))(citta)).toBe(false);
	});
	it('la normalizzazione della regex tocca solo i caratteri letterali', () => {
		expect(foldRegexLiterals('città')).toBe('citta');
		expect(foldRegexLiterals('\\D\\S\\W\\d')).toBe('\\D\\S\\W\\d');
		expect(foldRegexLiterals('[^\\D]é')).toBe('[^\\D]e');
		expect(foldRegexLiterals('Ærtai')).toBe('(?:AE)rtai'); // niente minuscole: la regex è case-insensitive
		expect(foldRegexLiterals('æ+')).toBe('(?:ae)+');
		expect(foldRegexLiterals('[æé]')).toBe('[æe]'); // in una classe una lettera resta una lettera
		expect(foldRegexLiterals('\\é')).toBe('\\é'); // gli escape restano come sono
		expect(foldRegexLiterals('[]é]')).toBe('[]e]');
		expect(foldRegexLiterals('a{2,3}')).toBe('a{2,3}');
		expect(foldRegexLiterals('﹖')).toBe('\\?'); // NFKD dà un metacarattere: va escapato
	});
	it('\\D e simili mantengono il loro significato', () => {
		const digits = makeCard({ faces: [face('T', 'Sorcery', '123')] });
		expect(compile('o', regex('^\\D'))(digits)).toBe(false);
		expect(compile('o', regex('^\\d+$'))(digits)).toBe(true);
		expect(compile('o', regex('\\D'))(bolt)).toBe(true);
	});
	it('regex di 201 caratteri -> warning, 200 ok', () => {
		expect(warning('o', regex('a'.repeat(201)))).toMatch(/regex/i);
		expect(typeof findOperator('o')!.compile(':', regex('a'.repeat(200)))).toBe('function');
	});
	it('regex non valida -> warning', () => {
		expect(warning('o', regex('(unclosed'))).toMatch(/regex/i);
	});
	it('!= nega', () => {
		const p = compile('o', str('draw a card'), '!=');
		expect(p(fireIce)).toBe(false);
		expect(p(bolt)).toBe(true);
	});
	it('operatore non valido -> warning con la prima chiave', () => {
		expect(warning('o', word('x'), '<')).toBe('Operatore non valido per o');
	});
});

describe('type (t:)', () => {
	it('tipo inglese', () => {
		const p = compile('t', word('goblin'));
		expect(p(goblin)).toBe(true);
		expect(p(bolt)).toBe(false);
		expect(findOperator('type')).toBe(findOperator('t'));
	});
	it('tipo localizzato', () => {
		expect(compile('t', word('esploratore'))(goblin)).toBe(true);
		expect(compile('t', word('istantaneo'))(bolt)).toBe(true);
	});
	it('una parola di tipo inglese cerca solo nel tipo inglese (Scryfall)', () => {
		// Portuguese prints Drake as "Dragonete", German Auras of old as "Verzaubere Land"
		const drake = makeCard({
			typeNorm: 'creature — drake',
			localized: [loc('pt', 'Draco Azul', 'Criatura — Dragonete', '')]
		});
		const aura = makeCard({
			typeNorm: 'enchantment — aura',
			localized: [loc('de', 'Fäulnis', 'Verzaubere Land', '')]
		});
		expect(compile('t', word('dragon'))(drake)).toBe(false);
		expect(compile('t', word('land'))(aura)).toBe(false);
		expect(compile('t', word('legendary creature'))(drake)).toBe(false);
		// non-English words still reach the printed type lines
		expect(compile('t', word('dragonete'))(drake)).toBe(true);
		expect(compile('t', word('verzaubere'))(aura)).toBe(true);
		expect(compile('t', word('creatura'))(goblin)).toBe(true);
	});
	it('regex -> warning', () => {
		expect(warning('t', regex('gob'))).toMatch(/regex/i);
	});
	it('!= nega', () => {
		expect(compile('t', word('goblin'), '!=')(goblin)).toBe(false);
	});
});

describe('keyword (k:)', () => {
	it('uguaglianza esatta', () => {
		const p = compile('k', word('flying'));
		expect(p(goblin)).toBe(true);
		expect(compile('k', word('fly'))(goblin)).toBe(false);
		expect(compile('k', word('FLYING'))(goblin)).toBe(true);
		expect(p(bolt)).toBe(false);
		expect(findOperator('keyword')).toBe(findOperator('k'));
	});
	it('regex -> warning', () => {
		expect(warning('k', regex('fly'))).toMatch(/regex/i);
	});
	it('!= nega', () => {
		expect(compile('k', word('flying'), '!=')(goblin)).toBe(false);
	});
});

describe('artist (a:)', () => {
	const guay = makePrinting({ artistNorm: 'rebecca guay' });
	const other = makePrinting({ artistNorm: 'christopher moeller' });
	const none = makePrinting({ artistNorm: null });
	const card: IndexedCard = makeCard({ printings: [other, none, guay] });

	it('senza p basta una stampa', () => {
		const p = compile('a', str('rebecca guay'));
		expect(p(card)).toBe(true);
		expect(p(makeCard({ printings: [other, none] }))).toBe(false);
		expect(findOperator('artist')).toBe(findOperator('a'));
	});
	it('con p valuta solo quella stampa', () => {
		const p = compile('a', str('rebecca guay'));
		expect(p(card, guay)).toBe(true);
		expect(p(card, other)).toBe(false);
		expect(p(card, none)).toBe(false);
	});
	it('sottostringa', () => {
		expect(compile('a', word('guay'))(card)).toBe(true);
	});
	it('regex -> warning', () => {
		expect(warning('a', regex('guay'))).toMatch(/regex/i);
	});
	it('!= nega', () => {
		const p = compile('a', word('guay'), '!=');
		expect(p(card, guay)).toBe(false);
		expect(p(card, other)).toBe(true);
	});
});

describe('name: flavor names (Scryfall)', () => {
	const sarulf = makeCard({
		name: 'Sarulf, Realm Eater',
		flavorNamesNorm: ['zinogre, lord of lightning']
	});
	it('free words and exact names also match the flavor names of the printings', () => {
		expect(compile('__name', word('lightning'))(sarulf)).toBe(true);
		expect(compile('__exact', word('Zinogre, Lord of Lightning'))(sarulf)).toBe(true);
		expect(compile('__exact', word('Zinogre'))(sarulf)).toBe(false);
		expect(nameMatchLang(sarulf, 'zinogre')).toBe('en');
	});
});

describe('requiredLiteral (prefiltro delle regex)', () => {
	it('il testo letterale più lungo fuori da gruppi e classi, in minuscolo', () => {
		expect(requiredLiteral('^when .* dies')).toBe('when ');
		expect(requiredLiteral('\\bdestroy target (creature|artifact)\\b')).toBe('destroy target ');
		expect(requiredLiteral('Deals \\d+ damage')).toBe(' damage');
		expect(requiredLiteral('\\{t\\}: add')).toBe('{t}: add');
	});
	it('un carattere seguito da ?, * o {n,m} è facoltativo', () => {
		expect(requiredLiteral('cards?')).toBe('card');
		expect(requiredLiteral('abcd*x')).toBe('abc');
		expect(requiredLiteral('abcde{0,2}')).toBe('abcd');
	});
	it('nessun prefiltro con | fuori dai gruppi o senza almeno 3 caratteri', () => {
		expect(requiredLiteral('flying|reach')).toBeNull();
		expect(requiredLiteral('[a-z]+ ab')).toBe(' ab');
		expect(requiredLiteral('[a-z]+ a')).toBeNull();
		expect(requiredLiteral('\\d+')).toBeNull();
	});
	it('escape alfanumerici diversi da \\b \\d \\s \\w (e maiuscole): nessun prefiltro', () => {
		for (const pattern of [
			'destroy\\x20target',
			'destroy\\x{20}target',
			'\\pL+ destroy target',
			'destroy\\Q target\\E',
			'abc\\101def',
			'destroy\\ttarget'
		])
			expect(requiredLiteral(pattern), pattern).toBeNull();
		expect(requiredLiteral('\\Bdestroy\\s+target\\W')).toBe('destroy');
		const card = makeCard({ faces: [face('X', 'Sorcery', 'Destroy target creature.')] });
		expect(compile('o', regex('destroy\\x20target'))(card)).toBe(true);
	});
	it('il prefiltro non cambia i risultati', () => {
		const p = compile('o', regex('DEALS \\d'));
		expect(p(bolt)).toBe(true);
		expect(p(goblin)).toBe(false);
	});
});

describe('prefiltro a trigrammi dei testi localizzati', () => {
	const withGrams = (card: IndexedCard): IndexedCard => {
		const bits = new Uint32Array(GRAM_WORDS);
		for (const l of card.localized)
			for (const t of [l.nameNorm, l.typeNorm, l.textNorm]) addGrams(bits, t);
		return { ...card, localizedGrams: bits };
	};
	const fast = withGrams(bolt);
	it('o:, regex, ~, t:, nome ed esatto danno gli stessi risultati', () => {
		for (const [key, value, expected] of [
			['o', str('infligge 3'), true],
			['o', str('infligge 4'), false],
			['o', regex('^fulmine infligge'), true],
			['o', str('~ infligge 3'), true],
			['t', word('istantaneo'), true],
			['t', word('incantesimo'), false],
			['__name', word('fulmine'), true],
			['__exact', word('Fulmine'), true],
			['__name', word('saetta'), false]
		] as const) {
			expect(compile(key, value)(fast), `${key}:${value.raw}`).toBe(expected);
			expect(compile(key, value)(bolt), `${key}:${value.raw}`).toBe(expected);
		}
		expect(nameMatchLang(fast, 'fulmine')).toBe('it');
	});
});
