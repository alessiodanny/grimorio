/**
 * Examples of the system prompt (spec fase 3 §4): phrase → query, half in Italian, half in English.
 * They must not appear in the eval set (tests/nl/phrases.json): a test checks it.
 * Every query must parse and compile without warnings (tests/unit/nl/prompt.test.ts).
 */
export interface NlExample {
	lang: 'it' | 'en';
	phrase: string;
	status: 'ok' | 'unsupported';
	/** Empty when unsupported. */
	query: string;
}

const ok = (lang: 'it' | 'en', phrase: string, query: string): NlExample => ({
	lang,
	phrase,
	status: 'ok',
	query
});
const no = (lang: 'it' | 'en', phrase: string): NlExample => ({
	lang,
	phrase,
	status: 'unsupported',
	query: ''
});

export const NL_EXAMPLES: readonly NlExample[] = [
	ok('it', 'elfi verdi che costano poco', 't:elf c:g mv<=2'),
	ok('en', 'red instants that deal damage to any target', 't:instant c:r o:"damage to any target"'),
	ok('it', 'creature leggendarie bianco-blu da usare come comandante', 'is:commander id=wu'),
	ok('en', 'cheap green creatures that add mana', 't:creature c:g o:add mv<=2'),
	ok('it', 'draghi rossi con forza almeno 5', 't:dragon c:r pow>=5'),
	ok('en', 'artifacts legal in pauper that draw cards', 't:artifact f:pauper o:"draw a card"'),
	ok('it', 'carte che costano meno di un euro su cardmarket', 'cm<1'),
	ok(
		'it',
		'mitiche con una copia italiana sotto i 50 centesimi su cardtrader',
		'r:mythic lang:it ct<0.5'
	),
	ok('en', 'mythic planeswalkers from 2020 or later', 't:planeswalker r:mythic year>=2020'),
	ok('it', 'terre non base legali in pauper', 't:land -t:basic f:pauper'),
	ok('en', 'blue counterspells costing two', 'c:u t:instant o:"counter target spell" mv=2'),
	ok('it', 'fulmine', '!"Fulmine"'),
	ok('en', 'the card called Lightning Bolt', '!"Lightning Bolt"'),
	ok(
		'en',
		'all printings of Counterspell, cheapest first',
		'!"Counterspell" unique:prints order:eur'
	),
	ok('it', 'goblin o elfi verdi', '(t:goblin or t:elf) c:g'),
	ok(
		'en',
		'white creatures without flying with toughness 4 or more',
		't:creature c:w -k:flying tou>=4'
	),
	ok('it', 'carte che fanno pescare due carte', 'o:"draw two cards"'),
	ok('en', 'five-color commanders', 'is:commander id=wubrg'),
	ok('it', 'vampiri neri con legame vitale', 't:vampire c:b k:lifelink'),
	ok('en', 'creatures that destroy something when they enter', 't:creature o:enters o:destroy'),
	ok('it', 'aure economiche', 't:aura mv<=2'),
	ok('en', 'colorless artifacts under 2 dollars', 't:artifact c:c usd<2'),
	ok('it', 'carte bandite in modern', 'banned:modern'),
	ok('en', 'rare elves by mana value, highest first', 't:elf r:rare order:mv dir:desc'),
	ok('it', 'illustrate da Rebecca Guay', 'a:"rebecca guay"'),
	ok('en', 'multicolored instants', 't:instant c:m'),
	ok(
		'it',
		'stregonerie rosse che infliggono danno a ogni creatura',
		't:sorcery c:r o:"damage to each creature"'
	),
	no('it', 'le carte più forti di sempre'),
	no('en', 'build me a deck that beats dragons'),
	no('it', 'che tempo fa domani a Milano')
];
