import { expect, test } from '@playwright/test';

/**
 * The budget version of a deck (fase 6) on the fixtures with the made-up prices of
 * `tests/fixtures/fake-prices.ts`: Lotus Petal costs 0,92 €, Mox Opal 0,11 €, both legal in Legacy.
 */

const uniqueId = (name: string) =>
	`${name}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

test('dal deck alle sostituzioni proposte, fino al nuovo deck', async ({ page }) => {
	const id = uniqueId('bud');
	await page.goto(`/auth/fake?next=${encodeURIComponent('/it/decks/import')}`);
	await page.locator('input[name=code]').fill(`${id}:Budget`);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL('**/it/decks/import');
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	await page.getByLabel('Nome').fill('Petali');
	await page.getByLabel('Lista').fill('4 Lotus Petal\n4 Lightning Bolt\n52 Island');
	await page.getByRole('button', { name: 'Crea il deck' }).click();
	await page.waitForURL(/\/it\/deck\/[0-9A-Za-z]{10}\//);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');

	await page.getByRole('link', { name: 'Versione budget' }).click();
	await page.waitForURL(/\/it\/deck\/[0-9A-Za-z]{10}\/budget/);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	// the deck has no format: the page asks for one
	await expect(page.getByRole('alert')).toContainText('Il deck non ha un formato');
	await page.getByLabel('Formato').selectOption({ label: 'Legacy' });
	await page.getByRole('button', { name: 'Proponi' }).click();
	await page.waitForURL(/format=legacy/);

	const petal = page.getByTestId('budget-row').filter({ hasText: 'Lotus Petal' });
	await expect(petal.getByRole('radio', { name: /Mox Opal/ })).toBeChecked();
	await expect(page.getByTestId('budget-total')).not.toHaveText('');
	const before = await page.getByTestId('budget-total').textContent();
	// keeping the card brings the spending back up
	await petal.getByRole('radio', { name: /Tieni questa carta/ }).check();
	await expect(page.getByTestId('budget-total')).not.toHaveText(before!);
	await petal.getByRole('radio', { name: /Mox Opal/ }).check();
	await expect(page.getByTestId('budget-total')).toHaveText(before!);

	await page.getByRole('button', { name: 'Salva come nuovo deck' }).click();
	await page.waitForURL(/\/it\/deck\/[0-9A-Za-z]{10}\/petali-budget/);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Petali (budget)');
	await expect(page.getByRole('link', { name: 'Mox Opal' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Lotus Petal' })).toHaveCount(0);
});
