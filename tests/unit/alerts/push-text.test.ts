import { describe, expect, it } from 'vitest';
import { pushText } from '../../../src/lib/alerts/push-text.ts';

describe('pushText (fase 10 §7.2)', () => {
	it('one summary, in Italian', () => {
		expect(pushText('it', { wishlist: 2, searches: 1 })).toEqual({
			title: 'Tapped',
			body: '2 carte sotto la tua soglia, 1 ricerca con carte nuove'
		});
		expect(pushText('it', { wishlist: 1, searches: 2 }).body).toBe(
			'1 carta sotto la tua soglia, 2 ricerche con carte nuove'
		);
		expect(pushText('it', { wishlist: 0, searches: 3 }).body).toBe('3 ricerche con carte nuove');
		expect(pushText('it', { wishlist: 1, searches: 0 }).body).toBe('1 carta sotto la tua soglia');
	});

	it('in English, and English for any other language', () => {
		expect(pushText('en', { wishlist: 2, searches: 1 }).body).toBe(
			'2 cards below your threshold, 1 search with new cards'
		);
		expect(pushText('en', { wishlist: 1, searches: 2 }).body).toBe(
			'1 card below your threshold, 2 searches with new cards'
		);
		expect(pushText('fr', { wishlist: 1, searches: 0 }).body).toBe('1 card below your threshold');
	});
});
