import { expect, test } from '@playwright/test';

/** The wishlist (fase 10 §8): from «Desidero» on the card page to the purchase optimizer. */

const CARD = '/it/card/fdc/163'; // Lightning Bolt

test('lista dei desideri: Desidero, soglie, modifica, acquisto, rimozione', async ({ page }) => {
	// without an account «Desidero» leads to the login, and back to the card
	await page.goto(CARD);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	const login = page.getByRole('link', { name: 'Desidero' });
	await expect(login).toHaveAttribute('href', /\/it\/login\?next=.*%2Fit%2Fcard%2Ffdc%2F163/);

	const id = `wish${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
	await page.goto(`/auth/fake?next=${encodeURIComponent(CARD)}`);
	await page.locator('input[name=code]').fill(`${id}:Desideri`);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL(`**${CARD}`);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');

	const box = page.getByRole('region', { name: 'Desidero' });
	await box.getByRole('radio', { name: 'Questa stampa' }).check();
	await box.getByLabel('Sotto (€)').fill('100');
	await box.getByRole('button', { name: 'Aggiungi alla lista' }).click();
	await expect(box.getByText('Nella tua lista dei desideri')).toBeVisible();
	await expect(box.getByText(/Questa stampa · Normale · Sotto 100,00/)).toBeVisible();

	// from the user menu
	await page.getByLabel('Menu di Desideri').click();
	await page.getByRole('link', { name: 'Lista dei desideri', exact: true }).click();
	await page.waitForURL('**/it/wishlist');
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	const row = page.getByTestId('wishlist-row');
	await expect(row).toHaveCount(1);
	await expect(row).toContainText('Lightning Bolt');
	await expect(row).toContainText('Sotto 100,00');
	await expect(row).toContainText(/CardTrader/);

	await row.getByText('Modifica').click();
	await row.getByLabel('Se scende del (%)').fill('20');
	await row.getByRole('button', { name: 'Salva' }).click();
	await expect(row).toContainText('Se scende del 20%');

	await page.getByRole('link', { name: 'Compra queste carte' }).click();
	await page.waitForURL(/\/it\/buy\?wishlist=1/);
	await expect(page.getByLabel('Lista')).toHaveValue('1 Lightning Bolt');
	await expect(
		page.getByText(/Stampa e finitura scelte nella lista non vengono imposte/)
	).toBeVisible();

	await page.goto('/it/wishlist');
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	await page.getByRole('button', { name: 'Rimuovi Lightning Bolt dalla lista' }).click();
	await expect(page.getByText(/La tua lista è vuota/)).toBeVisible();
});
