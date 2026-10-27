import * as m from '#lib/paraglide/messages.js';

/** Un operatore della guida: le chiavi come si scrivono, la spiegazione (nei messaggi) e una query d'esempio. */
export interface SyntaxOperator {
	id: string;
	/** Chiavi come si digitano; vuote per la parola libera (la guida mostra `keyLabel`). */
	keys: string[];
	keyLabel?: () => string;
	meaning: () => string;
	example: string;
}

/** Gli operatori della specifica §6.2, uno per riga della tabella, con un esempio ciascuno. */
export const SYNTAX_OPERATORS: readonly SyntaxOperator[] = [
	{ id: 'name', keys: [], keyLabel: m.syntax_key_word, meaning: m.syntax_op_name, example: 'bolt' },
	{ id: 'exact', keys: ['!"…"'], meaning: m.syntax_op_exact, example: '!"Lightning Bolt"' },
	{ id: 'type', keys: ['t', 'type'], meaning: m.syntax_op_type, example: 't:goblin' },
	{
		id: 'oracle',
		keys: ['o', 'oracle'],
		meaning: m.syntax_op_oracle,
		example: 'o:"draw a card"'
	},
	{ id: 'color', keys: ['c', 'color'], meaning: m.syntax_op_color, example: 'c:rg' },
	{ id: 'identity', keys: ['id', 'identity'], meaning: m.syntax_op_identity, example: 'id:wub' },
	{
		id: 'mv',
		keys: ['mv', 'cmc', 'manavalue'],
		meaning: m.syntax_op_mv,
		example: 'mv<=3'
	},
	{ id: 'mana', keys: ['m', 'mana'], meaning: m.syntax_op_mana, example: 'm:rr' },
	{
		id: 'stats',
		keys: ['pow', 'power', 'tou', 'toughness', 'loy', 'loyalty'],
		meaning: m.syntax_op_stats,
		example: 'pow>=4'
	},
	{ id: 'rarity', keys: ['r', 'rarity'], meaning: m.syntax_op_rarity, example: 'r:mythic' },
	{
		id: 'set',
		keys: ['s', 'set', 'e', 'edition'],
		meaning: m.syntax_op_set,
		example: 's:khm'
	},
	{
		id: 'format',
		keys: ['f', 'format', 'legal'],
		meaning: m.syntax_op_format,
		example: 'f:modern'
	},
	{
		id: 'banned',
		keys: ['banned', 'restricted'],
		meaning: m.syntax_op_banned,
		example: 'banned:legacy'
	},
	{ id: 'keyword', keys: ['k', 'keyword'], meaning: m.syntax_op_keyword, example: 'k:flying' },
	{ id: 'artist', keys: ['a', 'artist'], meaning: m.syntax_op_artist, example: 'a:"rebecca guay"' },
	{ id: 'year', keys: ['year'], meaning: m.syntax_op_year, example: 'year>=2020' },
	{ id: 'lang', keys: ['lang'], meaning: m.syntax_op_lang, example: 'lang:it' },
	{ id: 'price', keys: ['eur', 'usd'], meaning: m.syntax_op_price, example: 'eur<1' },
	{ id: 'cm', keys: ['cm'], meaning: m.syntax_op_cm, example: 'cm<0.5' },
	{ id: 'ct', keys: ['ct'], meaning: m.syntax_op_ct, example: 'lang:it ct<1' },
	{ id: 'is', keys: ['is'], meaning: m.syntax_op_is, example: 'is:commander' },
	{ id: 'order', keys: ['order'], meaning: m.syntax_op_order, example: 't:dragon order:mv' },
	{
		id: 'dir',
		keys: ['dir'],
		meaning: m.syntax_op_dir,
		example: 't:dragon order:mv dir:desc'
	},
	{
		id: 'unique',
		keys: ['unique'],
		meaning: m.syntax_op_unique,
		example: '!"Lightning Bolt" unique:prints'
	}
];

/** Regole per combinare i termini (AND, or, negazione, parentesi, confronti, virgolette, regex, colori). */
export const SYNTAX_RULES: readonly { id: string; meaning: () => string; example: string }[] = [
	{ id: 'and', meaning: m.syntax_rule_and, example: 't:elf c:g' },
	{ id: 'or', meaning: m.syntax_rule_or, example: 't:elf or t:goblin' },
	{ id: 'not', meaning: m.syntax_rule_not, example: 'c:g -t:creature' },
	{ id: 'parens', meaning: m.syntax_rule_parens, example: '(t:elf or t:goblin) c:g' },
	{ id: 'compare', meaning: m.syntax_rule_compare, example: 'mv>=5 pow<=2' },
	{ id: 'quotes', meaning: m.syntax_rule_quotes, example: 'o:"enters the battlefield"' },
	{ id: 'regex', meaning: m.syntax_rule_regex, example: 'o:/draw (a|two) cards?/' },
	{ id: 'colors', meaning: m.syntax_rule_colors, example: 'c=rg' }
];

export interface ColorRow {
	/** Il nome come si scrive dopo `c:` (per i colori singoli, in inglese e in italiano). */
	names: string[];
	letters: string;
}

const row = (letters: string, ...names: string[]): ColorRow => ({ names, letters });

/** Colori, incolore e multicolore, gilde e frazioni (specifica §6.3). */
export const COLOR_GROUPS: readonly {
	id: 'basic' | 'special' | 'guilds' | 'shards';
	title: () => string;
	rows: ColorRow[];
}[] = [
	{
		id: 'basic',
		title: m.syntax_colors_basic,
		rows: [
			row('W', 'white', 'bianco'),
			row('U', 'blue', 'blu'),
			row('B', 'black', 'nero'),
			row('R', 'red', 'rosso'),
			row('G', 'green', 'verde')
		]
	},
	{
		id: 'special',
		title: m.syntax_colors_special,
		rows: [row('', 'c', 'colorless', 'incolore'), row('', 'm', 'multicolor', 'multicolore')]
	},
	{
		id: 'guilds',
		title: m.syntax_colors_guilds,
		rows: [
			row('WU', 'azorius'),
			row('UB', 'dimir'),
			row('BR', 'rakdos'),
			row('RG', 'gruul'),
			row('GW', 'selesnya'),
			row('WB', 'orzhov'),
			row('UR', 'izzet'),
			row('BG', 'golgari'),
			row('RW', 'boros'),
			row('GU', 'simic')
		]
	},
	{
		id: 'shards',
		title: m.syntax_colors_shards,
		rows: [
			row('GWU', 'bant'),
			row('WUB', 'esper'),
			row('UBR', 'grixis'),
			row('BRG', 'jund'),
			row('RGW', 'naya'),
			row('WBG', 'abzan'),
			row('URW', 'jeskai'),
			row('BGU', 'sultai'),
			row('RWB', 'mardu'),
			row('GUR', 'temur')
		]
	}
];

/** Percorso (non localizzato) della ricerca di una query d'esempio. */
export const searchPath = (query: string): string => `/search?${new URLSearchParams({ q: query })}`;
