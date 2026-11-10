import { describe, expect, it } from 'vitest';
import { oddsText } from '#lib/ui/trial-odds.ts';

describe('oddsText', () => {
	it('number and words, singular for one (fase 10 §6.3)', () => {
		expect(oddsText(0.75, 'hands', 'it')).toBe('75% (3 mani su 4)');
		expect(oddsText(0.5, 'hands', 'it')).toBe('50% (1 mano su 2)');
		expect(oddsText(0.5, 'games', 'it')).toBe('50% (1 partita su 2)');
		expect(oddsText(0.5, 'games', 'en')).toBe('50% (1 game in 2)');
		expect(oddsText(0.03, 'games', 'it')).toBe('3% (meno di 1 su 20)');
		expect(oddsText(0, 'games', 'it')).toBe('0% (mai)');
	});
});
