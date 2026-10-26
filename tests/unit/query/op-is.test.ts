import { describe, expect, it } from 'vitest';
import { makeCard, makeFace } from './fixtures';
import { compile, warning } from './op-helpers';

describe('is:', () => {
	it('commander: leggendaria e creatura, oppure testo dedicato', () => {
		expect(compile('is', 'commander')(makeCard({ typeNorm: 'legendary creature — elf' }))).toBe(
			true
		);
		expect(compile('is', 'commander')(makeCard({ typeNorm: 'legendary artifact' }))).toBe(false);
		expect(compile('is', 'commander')(makeCard({ typeNorm: 'creature — elf' }))).toBe(false);
		expect(
			compile(
				'is',
				'commander'
			)(
				makeCard({
					typeNorm: 'legendary planeswalker — x',
					textNorm: 'x can be your commander.'
				})
			)
		).toBe(true);
	});
	it('commander: anche Veicoli e Astronavi leggendari con forza, mai se bandita in commander', () => {
		const station = makeCard({ typeNorm: 'legendary artifact — spacecraft', power: 7 });
		const vehicle = makeCard({ typeNorm: 'legendary artifact — vehicle', power: null });
		const golos = makeCard({
			typeNorm: 'legendary artifact creature — scout',
			legalities: { commander: 'banned' }
		});
		expect(compile('is', 'commander')(station)).toBe(true);
		expect(compile('is', 'commander')(vehicle)).toBe(false);
		expect(compile('is', 'commander')(golos)).toBe(false);
	});
	it('dfc: transform, modal_dfc, meld, flip', () => {
		for (const layout of ['transform', 'modal_dfc', 'meld', 'flip']) {
			expect(compile('is', 'dfc')(makeCard({ layout }))).toBe(true);
		}
		expect(compile('is', 'dfc')(makeCard({ layout: 'normal' }))).toBe(false);
		expect(compile('is', 'dfc')(makeCard({ layout: 'split' }))).toBe(false);
	});
	it('mdfc, split, adventure', () => {
		expect(compile('is', 'mdfc')(makeCard({ layout: 'modal_dfc' }))).toBe(true);
		expect(compile('is', 'mdfc')(makeCard({ layout: 'transform' }))).toBe(false);
		expect(compile('is', 'split')(makeCard({ layout: 'split' }))).toBe(true);
		expect(compile('is', 'split')(makeCard({ layout: 'normal' }))).toBe(false);
		expect(compile('is', 'adventure')(makeCard({ layout: 'adventure' }))).toBe(true);
		expect(compile('is', 'adventure')(makeCard({ layout: 'normal' }))).toBe(false);
	});
	it('permanent: né instant né sorcery', () => {
		expect(compile('is', 'permanent')(makeCard({ typeNorm: 'creature — elf' }))).toBe(true);
		expect(compile('is', 'permanent')(makeCard({ typeNorm: 'land' }))).toBe(true);
		expect(compile('is', 'permanent')(makeCard({ typeNorm: 'instant' }))).toBe(false);
		expect(compile('is', 'permanent')(makeCard({ typeNorm: 'sorcery' }))).toBe(false);
	});
	it('permanent: basta una faccia permanente (avventure, mdfc)', () => {
		const card = makeCard({
			typeNorm: 'instant\nland',
			faces: [makeFace({ typeLine: 'Instant' }), makeFace({ typeLine: 'Land' })]
		});
		expect(compile('is', 'permanent')(card)).toBe(true);
	});
	it('spell: Contraption e Attraction non si lanciano', () => {
		expect(compile('is', 'spell')(makeCard({ typeNorm: 'artifact — contraption' }))).toBe(false);
		expect(compile('is', 'spell')(makeCard({ typeNorm: 'artifact — attraction' }))).toBe(false);
	});
	it('spell: non una terra', () => {
		expect(compile('is', 'spell')(makeCard({ typeNorm: 'instant' }))).toBe(true);
		expect(compile('is', 'spell')(makeCard({ typeNorm: 'creature — elf' }))).toBe(true);
		expect(compile('is', 'spell')(makeCard({ typeNorm: 'basic land — forest' }))).toBe(false);
	});
	it('vanilla: creatura senza testo', () => {
		expect(compile('is', 'vanilla')(makeCard({ typeNorm: 'creature — bear', textNorm: '' }))).toBe(
			true
		);
		expect(
			compile('is', 'vanilla')(makeCard({ typeNorm: 'creature — bear', textNorm: 'flying' }))
		).toBe(false);
		expect(compile('is', 'vanilla')(makeCard({ typeNorm: 'land', textNorm: '' }))).toBe(false);
	});
	it('reserved', () => {
		expect(compile('is', 'reserved')(makeCard({ reserved: true }))).toBe(true);
		expect(compile('is', 'reserved')(makeCard({ reserved: false }))).toBe(false);
	});
	it('maiuscole, = e !=', () => {
		expect(compile('is', 'RESERVED')(makeCard({ reserved: true }))).toBe(true);
		expect(compile('is', 'reserved', '=')(makeCard({ reserved: true }))).toBe(true);
		expect(compile('is', 'reserved', '!=')(makeCard({ reserved: true }))).toBe(false);
		expect(compile('is', 'reserved', '!=')(makeCard({ reserved: false }))).toBe(true);
	});
	it('valore sconosciuto o operatore non valido → warning', () => {
		expect(warning('is', 'boh')).toMatch(/boh/);
		expect(warning('is', 'toString')).toMatch(/toString/);
		expect(warning('is', 'reserved', '>')).toMatch(/is/);
	});
});

describe('is:vanilla su più facce', () => {
	it('conta la faccia frontale: un retro vanilla non basta (Ecstatic Awakener)', () => {
		const card = makeCard({
			layout: 'transform',
			faces: [
				makeFace({ typeLine: 'Creature — Human', text: 'Sacrifice another creature: transform.' }),
				makeFace({ typeLine: 'Creature — Demon', text: '' })
			]
		});
		expect(compile('is', 'vanilla')(card)).toBe(false);
	});
	it('basta una faccia creatura senza testo (avventure)', () => {
		const card = makeCard({
			layout: 'adventure',
			typeNorm: 'creature — merfolk\nsorcery — adventure',
			textNorm: '\nventure into the dungeon.',
			faces: [
				makeFace({ typeLine: 'Creature — Merfolk', text: '' }),
				makeFace({ typeLine: 'Sorcery — Adventure', text: 'Venture into the dungeon.' })
			]
		});
		expect(compile('is', 'vanilla')(card)).toBe(true);
	});
});
