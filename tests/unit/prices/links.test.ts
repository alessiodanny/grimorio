import { describe, expect, it } from 'vitest';
import { shopLinks, withParams } from '../../../src/lib/server/prices/links.ts';

describe('withParams', () => {
	it('appends with ? or &, ignoring a leading ? or & in the params', () => {
		expect(withParams('https://x.test/a', 'ref=1')).toBe('https://x.test/a?ref=1');
		expect(withParams('https://x.test/a?b=2', '?ref=1&c=3')).toBe('https://x.test/a?b=2&ref=1&c=3');
		expect(withParams('https://x.test/a?b=2', '&ref=1')).toBe('https://x.test/a?b=2&ref=1');
		expect(withParams('https://x.test/a', undefined)).toBe('https://x.test/a');
		expect(withParams('https://x.test/a', '  ')).toBe('https://x.test/a');
	});
});

describe('shopLinks', () => {
	const bolt = { cardmarketId: 758376, blueprintId: 1234, name: 'Jace, the Mind Sculptor' };

	it('links the Cardmarket product and the CardTrader blueprint directly, without affiliation', () => {
		expect(shopLinks(bolt, 'it', {})).toEqual({
			cardmarket: 'https://www.cardmarket.com/it/Magic/Products?idProduct=758376',
			cardtrader: 'https://www.cardtrader.com/cards/1234',
			sponsored: { cardmarket: false, cardtrader: false }
		});
	});

	it('falls back to a search by name without ids', () => {
		const links = shopLinks({ ...bolt, cardmarketId: null, blueprintId: null }, 'en', {});
		expect(links.cardmarket).toBe(
			'https://www.cardmarket.com/en/Magic/Products/Search?searchString=Jace%2C%20the%20Mind%20Sculptor'
		);
		expect(links.cardtrader).toBe(
			'https://www.cardtrader.com/search?q=Jace%2C%20the%20Mind%20Sculptor'
		);
	});

	it('adds the affiliate params and marks the links as sponsored', () => {
		const links = shopLinks(bolt, 'en', {
			cardmarket: 'referrer=tapped',
			cardtrader: 'share_code=t1'
		});
		expect(links.cardmarket).toBe(
			'https://www.cardmarket.com/en/Magic/Products?idProduct=758376&referrer=tapped'
		);
		expect(links.cardtrader).toBe('https://www.cardtrader.com/cards/1234?share_code=t1');
		expect(links.sponsored).toEqual({ cardmarket: true, cardtrader: true });
	});
});
