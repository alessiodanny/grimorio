import { describe, expect, it } from 'vitest';
import { parseDeckText } from '../../../src/lib/deck/text-import.ts';
import { nameKey, resolveNames } from '../../../src/lib/server/deck/names.ts';
import { buildMiniIndex } from '../search/mini-index.ts';

const index = buildMiniIndex();
const resolve = (text: string) => resolveNames(index, parseDeckText(text).lines);
const nameOf = (oracleId: string) => index.byOracleId.get(oracleId)!.name;
const oracle = (name: string) => index.cards.find((c) => c.name === name)!.oracleId;

describe('nameKey', () => {
	it('ignores case, accents and how the split is written', () => {
		expect(nameKey('FIRE/ice')).toBe('fire // ice');
		expect(nameKey('Fire//Ice')).toBe(nameKey('Fire // Ice'));
		expect(nameKey('Jötun')).toBe('jotun');
	});
});

describe('resolveNames', () => {
	it('finds English names, faces, split names and printed names in other languages', () => {
		const { resolved, unresolved } = resolve(
			[
				'4 lightning bolt',
				'1 Delver of Secrets',
				'1 Insectile Aberration',
				'1 Fire // Ice',
				'1 Fire/Ice',
				'1 Bonecrusher Giant',
				'2 Fulmine',
				'1 Not A Real Card'
			].join('\n')
		);
		expect(resolved.map((r) => nameOf(r.oracleId))).toEqual([
			'Lightning Bolt',
			'Delver of Secrets // Insectile Aberration',
			'Delver of Secrets // Insectile Aberration',
			'Fire // Ice',
			'Fire // Ice',
			'Bonecrusher Giant // Stomp',
			'Lightning Bolt'
		]);
		expect(resolved[0].cardName).toBe('Lightning Bolt');
		expect(unresolved.map((u) => [u.line, u.name])).toEqual([[8, 'Not A Real Card']]);
	});

	it('takes the printing of set and number, and warns when it does not exist', () => {
		const bolt = index.cards.find((c) => c.name === 'Lightning Bolt')!;
		const fdc = bolt.printings.find((p) => p.set === 'fdc')!;
		const { resolved, warnings } = resolve(
			`1 Lightning Bolt (FDC) ${fdc.cn}\n1 Lightning Bolt (XXX) 1\n1 Lightning Bolt`
		);
		expect(resolved.map((r) => r.printingId)).toEqual([fdc.id, null, null]);
		expect(warnings).toEqual([{ line: 2, code: 'printing-not-found', name: 'Lightning Bolt' }]);
	});

	it('prefers a full card name to a face of another card', () => {
		// Fire // Ice has a face "Fire": a made-up card named "Fire" must win over it
		const fire = {
			...index.byOracleId.get(oracle('Lightning Bolt'))!,
			oracleId: 'fire-card',
			name: 'Fire'
		};
		const withFire = {
			...index,
			cards: [...index.cards, { ...fire, faces: [{ ...fire.faces[0], name: 'Fire' }] }]
		};
		const { resolved, warnings } = resolveNames(withFire, parseDeckText('1 Fire').lines);
		expect(resolved[0].oracleId).toBe('fire-card');
		expect(warnings).toEqual([]);
		expect(resolveNames(index, parseDeckText('1 Fire').lines).resolved[0].cardName).toBe(
			'Fire // Ice'
		);
	});

	it('falls back to tokens and other extras when no playable card has the name', () => {
		const { resolved } = resolve('1 Goblin');
		expect(resolved).toHaveLength(1);
		expect(index.byOracleId.get(resolved[0].oracleId)!.isExtra).toBe(true);
	});
});
