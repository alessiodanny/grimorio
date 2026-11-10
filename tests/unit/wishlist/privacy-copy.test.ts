import { describe, expect, it } from 'vitest';
import en from '../../../messages/en.json';
import it_ from '../../../messages/it.json';

/** Fase 10 §2: the privacy page and the account page name the wishlist with the other data kept. */
describe('privacy and account copy', () => {
	it('names the wishlist wherever the kept data are listed', () => {
		for (const key of [
			'account_data_help',
			'privacy_account',
			'privacy_intro_accounts',
			'privacy_description_accounts',
			'account_delete_help'
		] as const) {
			expect(it_[key], `it ${key}`).toMatch(/lista dei desideri/i);
			expect(en[key], `en ${key}`).toMatch(/wishlist/i);
			// fase 10 §9
			expect(it_[key], `it ${key}`).toMatch(/ricerche salvate/i);
			expect(en[key], `en ${key}`).toMatch(/saved searches/i);
		}
		// fase 10 §7.5: what the alert centre keeps
		expect(it_.privacy_account).toMatch(/avvisi.*90 giorni/i);
		expect(en.privacy_account).toMatch(/alerts.*90 days/i);
	});
});
