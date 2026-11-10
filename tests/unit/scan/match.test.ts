import { describe, expect, it } from 'vitest';
import type { Reading } from '#lib/scan/types.ts';
import { matchName, matchReading, printingsOf } from '../../../src/lib/server/scan/match.ts';
import { makeCard, makePrinting } from '../query/fixtures.ts';
import { indexOf, localized } from './helpers.ts';

const p = (set: string, cn: string, released: string, more = {}) =>
	makePrinting({
		id: `${set}-${cn}-${'lang' in more ? more.lang : 'en'}`,
		set,
		cn,
		released,
		...more
	});

const solRing = makeCard({
	name: 'Sol Ring',
	localized: [localized('it', 'Anello Solare')],
	printings: [
		p('fdc', '286', '2024-11-15', { trendPrice: 1.5, finishes: ['nonfoil', 'foil'] }),
		p('frc', '21', '2025-02-07'),
		p('frc', '21', '2025-02-07', { lang: 'it' }),
		p('trc', '499', '2023-01-01')
	]
});
const bolt = makeCard({
	name: 'Lightning Bolt',
	localized: [localized('it', 'Fulmine')],
	printings: [
		p('fdc', '163', '2024-11-15'),
		p('slz', '305', '2024-06-01'),
		p('slz', '63', '2024-06-01'),
		p('slc', '83', '2022-08-01'),
		p('m10', '146', '2009-07-17'),
		p('tle', '32', '2025-11-21', { lang: 'it' }),
		p('prm', '999', '2026-01-01', { digital: true })
	]
});
const index = indexOf([solRing, bolt]);

const reading = (over: Partial<Reading>): Reading => ({
	name: null,
	set: null,
	number: null,
	lang: 'en',
	foil: false,
	...over
});
const ids = (result: ReturnType<typeof matchReading>) =>
	result.status === 'uncertain'
		? result.candidates.map((c) => c.printingId)
		: result.status === 'recognized'
			? [result.candidate.printingId]
			: [];

describe('matchReading', () => {
	it('recognizes the exact printing from set, number and name', () => {
		const result = matchReading(index, reading({ name: 'Sol Ring', set: 'fdc', number: '286' }));
		expect(result).toMatchObject({
			status: 'recognized',
			foil: false,
			candidate: {
				printingId: 'fdc-286-en',
				name: 'Sol Ring',
				set: 'fdc',
				cn: '286',
				lang: 'en',
				trend: 1.5
			}
		});
	});

	it('never trusts a set and number whose card has another name', () => {
		const result = matchReading(
			index,
			reading({ name: 'Lightning Bolt', set: 'fdc', number: '286' })
		);
		expect(ids(result)).not.toContain('fdc-286-en');
		expect(ids(result).every((id) => bolt.printings.some((pr) => pr.id === id))).toBe(true);
	});

	it('tolerates a misread name', () => {
		expect(
			matchReading(index, reading({ name: 'Sol Rnig', set: 'fdc', number: '286' }))
		).toMatchObject({ status: 'recognized', candidate: { printingId: 'fdc-286-en' } });
	});

	it('keeps the language read on the English printing (fase 4 rule)', () => {
		expect(
			matchReading(index, reading({ name: 'Anello Solare', set: 'fdc', number: '286', lang: 'it' }))
		).toMatchObject({
			status: 'recognized',
			candidate: { printingId: 'fdc-286-en', lang: 'it', printedName: 'Anello Solare' }
		});
	});

	it('finds the number without leading zeros', () => {
		expect(
			matchReading(index, reading({ name: 'Sol Ring', set: 'fdc', number: '0286' }))
		).toMatchObject({ status: 'recognized', candidate: { cn: '286' } });
	});

	it('is uncertain with set and number but no name', () => {
		const result = matchReading(index, reading({ set: 'fdc', number: '286' }));
		expect(result.status).toBe('uncertain');
		expect(ids(result)[0]).toBe('fdc-286-en');
	});

	it('recognizes an Italian name with a single Italian printing', () => {
		expect(matchReading(index, reading({ name: 'Anello Solare', lang: 'it' }))).toMatchObject({
			status: 'recognized',
			candidate: { printingId: 'frc-21-it', lang: 'it' }
		});
		expect(matchReading(index, reading({ name: 'Fulmine', lang: 'it' }))).toMatchObject({
			status: 'recognized',
			candidate: { printingId: 'tle-32-it' }
		});
	});

	it('proposes 3 printings of a name, in the language read, newest first', () => {
		const result = matchReading(index, reading({ name: 'Lightning Bolt' }));
		expect(result.status).toBe('uncertain');
		expect(ids(result)).toEqual(['fdc-163-en', 'slz-63-en', 'slz-305-en']);
	});

	it('puts a partial set first', () => {
		expect(ids(matchReading(index, reading({ name: 'Lightning Bolt', set: 'sl' })))).toEqual([
			'slz-63-en',
			'slz-305-en',
			'slc-83-en'
		]);
	});

	it('recognizes a name with a single printing in the set read', () => {
		expect(
			matchReading(index, reading({ name: 'Lightning Bolt', set: 'm10', number: '9999' }))
		).toMatchObject({ status: 'recognized', candidate: { printingId: 'm10-146-en' } });
		const slz = matchReading(index, reading({ name: 'Lightning Bolt', set: 'slz' }));
		expect(slz.status).toBe('uncertain');
		expect(ids(slz).slice(0, 2)).toEqual(['slz-63-en', 'slz-305-en']);
	});

	it('never proposes digital printings', () => {
		const result = matchReading(index, reading({ name: 'Lightning Bolt', set: 'prm' }));
		expect(ids(result)).not.toContain('prm-999-en');
	});

	it('gives unrecognized for nothing or an unknown name', () => {
		expect(matchReading(index, null)).toEqual({ status: 'unrecognized', name: null, lang: null });
		expect(matchReading(index, reading({ name: 'Xyzzy Foo' }))).toEqual({
			status: 'unrecognized',
			name: 'Xyzzy Foo',
			lang: 'en'
		});
		// the language read stays with the row, for the search by name
		expect(matchReading(index, reading({ name: 'Xyzzy Foo', lang: 'it' }))).toMatchObject({
			lang: 'it'
		});
	});

	it('passes the foil read', () => {
		expect(
			matchReading(index, reading({ name: 'Sol Ring', set: 'fdc', number: '286', foil: true }))
		).toMatchObject({ foil: true });
	});
});

describe('matchName', () => {
	it('matches a typed name', () => {
		expect(matchName(index, 'anello solare', 'it')).toMatchObject({
			status: 'recognized',
			candidate: { printingId: 'frc-21-it' }
		});
		expect(matchName(index, 'lightning bolt', 'en').status).toBe('uncertain');
	});
});

describe('printingsOf', () => {
	it('lists the paper printings', () => {
		const all = printingsOf(index, bolt.oracleId, 'en').map((c) => c.printingId);
		expect(all).toHaveLength(6);
		expect(all).not.toContain('prm-999-en');
		expect(printingsOf(index, 'nope', 'en')).toEqual([]);
	});
});
