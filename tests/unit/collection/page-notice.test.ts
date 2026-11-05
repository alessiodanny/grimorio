import { describe, expect, it } from 'vitest';
import { collectionPage, VALUE_NOTICE_UNTIL } from '../../../src/lib/server/pages/collection.ts';
import { buildMiniIndex } from '../search/mini-index.ts';

const index = buildMiniIndex();

describe('valueNotice', () => {
	it('says why the total changed until VALUE_NOTICE_UNTIL, not after', () => {
		const params = new URLSearchParams();
		expect(VALUE_NOTICE_UNTIL).toBe('2027-01-31');
		expect(collectionPage(index, [], params, '2027-01-31').valueNotice).toBe(true);
		expect(collectionPage(index, [], params, '2027-02-01').valueNotice).toBe(false);
	});
});
