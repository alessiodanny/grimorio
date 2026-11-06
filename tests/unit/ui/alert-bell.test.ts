import { describe, expect, it } from 'vitest';
import { badgeText } from '#lib/ui/alert-bell.ts';

describe('badgeText (fase 10 §7.1)', () => {
	it('nothing at 0, the number up to 9, «9+» after', () => {
		expect(badgeText(0)).toBeNull();
		expect(badgeText(3)).toBe('3');
		expect(badgeText(9)).toBe('9');
		expect(badgeText(10)).toBe('9+');
	});
});
