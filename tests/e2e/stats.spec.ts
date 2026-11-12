import { expect, test } from '@playwright/test';

/** Usage numbers (fase 11). The e2e server has `ADMIN_ACCOUNTS=fake:e2e-admin`. */

// Playwright's own user agent says HeadlessChrome: a bot. A visitor has a normal browser.
const VISITOR_UA =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

test('le pagine viste arrivano nei numeri del sito, per sezione', async ({ browser }) => {
	const visitor = await browser.newContext({ userAgent: VISITOR_UA });
	const page = await visitor.newPage();
	await page.goto('/it/card/fdc/163');
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	await visitor.close();

	const owner = await browser.newPage();
	await owner.goto(`/auth/fake?next=${encodeURIComponent('/it/account')}`);
	await owner.locator('input[name=code]').fill('e2e-admin:Owner');
	await owner.getByRole('button', { name: 'Sign in' }).click();
	await owner.waitForURL('**/it/account');
	await owner.getByRole('link', { name: 'Numeri del sito' }).click();
	await owner.waitForURL('**/it/admin/stats');
	const sections = owner.getByTestId('stats-sections');
	const cards = sections.getByRole('row').filter({ hasText: 'Pagine carta' });
	await expect(cards).toBeVisible();
	expect(Number(await cards.getByRole('cell').nth(0).textContent())).toBeGreaterThanOrEqual(1);
	await expect(owner.getByRole('heading', { name: 'Pagine viste per giorno' })).toBeVisible();
	await owner.close();
});
