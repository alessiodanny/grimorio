import { describe, expect, it } from 'vitest';
import { parseColorValue } from '#lib/query/colors.ts';
import { compileQuery, MODIFIER_KEYS } from '#lib/query/compile.ts';
import { parse } from '#lib/query/parser.ts';
import '#lib/query/operators/all.ts';
import { findOperator } from '#lib/query/operators/index.ts';
import { COLOR_GROUPS, searchPath, SYNTAX_OPERATORS, SYNTAX_RULES } from '#lib/ui/syntax.ts';

const examples = [...SYNTAX_OPERATORS.map((o) => o.example), ...SYNTAX_RULES.map((r) => r.example)];

describe('syntax guide', () => {
	it('every example parses and compiles without warnings', () => {
		for (const q of examples) {
			const parsed = parse(q);
			expect(parsed.ok, q).toBe(true);
			if (!parsed.ok) continue;
			expect(compileQuery(parsed.ast).warnings, q).toEqual([]);
		}
	});

	it('lists every key of the §6.2 table, each an operator or a modifier', () => {
		const keys = SYNTAX_OPERATORS.flatMap((o) => o.keys).filter((k) => /^[a-z]+$/.test(k));
		for (const key of keys)
			expect(findOperator(key) ?? MODIFIER_KEYS.find((k) => k === key), key).toBeDefined();
		// every key and alias of the §6.2 table, long forms included
		const spec = [
			...['t', 'type', 'o', 'oracle', 'c', 'color', 'id', 'identity'],
			...['mv', 'cmc', 'manavalue', 'm', 'mana'],
			...['pow', 'power', 'tou', 'toughness', 'loy', 'loyalty'],
			...['r', 'rarity', 's', 'set', 'e', 'edition', 'f', 'format', 'legal'],
			...['banned', 'restricted', 'k', 'keyword', 'a', 'artist', 'year', 'lang'],
			...['eur', 'usd', 'is', 'order', 'dir', 'unique'],
			...['cm', 'ct'] // fase 2
		];
		for (const key of spec) expect(keys, key).toContain(key);
		expect(keys.toSorted()).toEqual(spec.toSorted()); // and nothing else
		expect(new Set(SYNTAX_OPERATORS.map((o) => o.id)).size).toBe(SYNTAX_OPERATORS.length);
	});

	it('the color table lists names the parser accepts: 5 colors, 10 guilds, 10 shards', () => {
		const group = (id: string) => COLOR_GROUPS.find((g) => g.id === id)!.rows;
		expect(group('basic')).toHaveLength(5);
		expect(group('guilds')).toHaveLength(10);
		expect(group('shards')).toHaveLength(10);
		for (const g of COLOR_GROUPS) {
			for (const { names } of g.rows)
				for (const name of names) expect(parseColorValue(name), name).not.toBeNull();
		}
		// the letters shown match the mask of the name
		for (const id of ['basic', 'guilds', 'shards']) {
			for (const { names, letters } of group(id)) {
				expect(parseColorValue(names[0]!), names[0]).toEqual(parseColorValue(letters));
			}
		}
	});

	it('searchPath encodes the query', () => {
		expect(searchPath('t:elf c:g')).toBe('/search?q=t%3Aelf+c%3Ag');
	});
});
