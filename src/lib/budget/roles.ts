/**
 * What a card does, read from its rules text (spec fase 6 §5.3): a closed list of functions, so that
 * an alternative keeps the deck's plan. The text is the index's `textNorm` (English, lowercase, no
 * reminder text); the card's own name can be anywhere in it.
 */

export const ROLES = [
	'removal',
	'counter',
	'draw',
	'tutor',
	'ramp',
	'mana',
	'wipe',
	'artifact-removal',
	'bounce',
	'discard',
	'tokens',
	'lifegain',
	'recursion',
	'protection',
	'pump',
	'counters',
	'sacrifice',
	'mill',
	'graveyard-hate'
] as const;
export type Role = (typeof ROLES)[number];

const NUMBER = String.raw`(?:\d+|x|one|two|three|four|five|six|seven|that many)`;

const PATTERNS: Record<Role, RegExp[]> = {
	removal: [
		/\b(?:destroy|exile) (?:up to (?:one|two|three) )?(?:another )?target (?:[a-z-]+ )*?(?:creature|planeswalker|permanent)/,
		new RegExp(String.raw`deals? ${NUMBER} damage to (?:any target|target (?:[a-z-]+ )*?creature)`),
		/target creature (?:an opponent controls )?gets -(?:\d+|x)\/-(?:\d+|x)/,
		/(?:target|each) (?:player|opponent) sacrifices (?:a|an|one) (?:creature|permanent|nonland)/
	],
	counter: [/\bcounter target\b/],
	draw: [new RegExp(String.raw`\bdraws? (?:a|an|${NUMBER}) (?:additional )?cards?\b`)],
	tutor: [
		/search (?:your|their) library for (?:(?!\b(?:land|plains|island|swamp|mountain|forest)\b)[^.\n])*\bcard/
	],
	ramp: [
		/search your library for (?:[^.\n])*\b(?:land|plains|island|swamp|mountain|forest)\b/,
		/put (?:a|an|up to \w+) (?:basic )?lands? cards? (?:from your hand )?onto the battlefield/,
		/you may play (?:an )?additional lands?/
	],
	mana: [
		/\badd (?:an amount of )?\{/,
		new RegExp(String.raw`\badd ${NUMBER} mana\b`),
		/\btreasure tokens?\b/
	],
	wipe: [
		/\b(?:destroy|exile) all (?:other )?(?:[a-z-]+ )*?(?:creatures|permanents)/,
		/\ball (?:other )?creatures get -/,
		/\beach creature gets -/,
		new RegExp(String.raw`deals? ${NUMBER} damage to each (?:other )?creature`),
		/\beach player sacrifices (?:all|each)/
	],
	'artifact-removal': [
		/\b(?:destroy|exile) (?:up to (?:one|two) )?target (?:artifact|enchantment|artifact or enchantment)\b/
	],
	bounce: [
		/\breturn (?:up to (?:one|two) )?target (?:[a-z-]+ )*?(?:creature|permanent|spell|artifact|enchantment)s? to (?:its|their) owner(?:'s|s') hands?/,
		/\breturn all (?:[a-z-]+ )*?(?:creatures|permanents) to their owners' hands/
	],
	discard: [
		/\b(?:target|each) (?:player|opponent)s? (?:reveals (?:their|his or her) hand and )?discards?\b/
	],
	tokens: [/\bcreates? (?:[^.\n]*?)\btokens?\b/],
	lifegain: [new RegExp(String.raw`\bgains? ${NUMBER} life\b`), /\bgain life equal\b/],
	recursion: [
		/\breturn (?:[^.\n]*?)from (?:your|a|any) graveyard to (?:your hand|the battlefield)/
	],
	protection: [
		/\b(?:gains?|have|has) (?:[a-z, ]*?)(?:hexproof|indestructible|protection from|shroud)\b/,
		/\bphases? out\b/
	],
	pump: [
		/\b(?:target creature|creatures you control|each creature you control)\b[^.\n]*?\bgets? \+(?:\d+|x)\/\+/
	],
	counters: [/\+1\/\+1 counters?\b/],
	sacrifice: [/\bsacrifice (?:a|another) (?:creature|artifact|permanent)\b/],
	mill: [/\bmills?\b/],
	'graveyard-hate': [
		/\bexile (?:all cards from )?(?:target player's|each opponent's|all) graveyards?\b/,
		/\bexile all cards from (?:target player's|each opponent's|all) graveyards?\b/
	]
};

/** The functions of a card, in the order of `ROLES`. */
export function rolesOf(text: string): Role[] {
	return ROLES.filter((role) => PATTERNS[role].some((re) => re.test(text)));
}
