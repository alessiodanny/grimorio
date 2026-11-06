import { expect, test } from '@playwright/test';

/** Saved searches (fase 10 §9): from «Salva ricerca» to the account and the home page. */

test('ricerche salvate: salva, home, avviso, rinomina, elimina', async ({ page }) => {
	// without an account there is nothing to save
	await page.goto('/it/search?q=t%3Adragon');
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	await expect(page.getByText('Salva ricerca')).toHaveCount(0);

	const id = `srch${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
	await page.goto(`/auth/fake?next=${encodeURIComponent('/it/search?q=t%3Adragon')}`);
	await page.locator('input[name=code]').fill(`${id}:Cercatore`);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL('**/it/search?q=t%3Adragon');
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');

	await page.getByText('Salva ricerca').click();
	await page.getByLabel('Nome').fill('Draghi');
	await page.getByRole('button', { name: 'Salva', exact: true }).click();
	await expect(page.getByText(/Ricerca salvata/)).toBeVisible();

	await page.goto('/it');
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	const home = page.getByTestId('home-searches');
	await expect(home).toContainText('Le tue ricerche');
	await home.getByRole('link', { name: 'Draghi' }).click();
	await page.waitForURL(/\/it\/search\?q=t%3Adragon$/);

	await page.goto('/it/account');
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	const list = page.getByTestId('saved-searches');
	const alert = list.getByRole('button', { name: /Avvisami delle carte nuove/ });
	await expect(alert).toHaveAttribute('aria-pressed', 'false');
	await alert.click();
	await expect(alert).toHaveAttribute('aria-pressed', 'true');
	await page.reload();
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	await expect(list.getByRole('button', { name: /Avvisami delle carte nuove/ })).toHaveAttribute(
		'aria-pressed',
		'true'
	);

	await list.getByText('Rinomina').click();
	await list.getByLabel('Nome').fill('Draghi rossi');
	await list.getByRole('button', { name: 'Salva', exact: true }).click();
	await expect(list.getByRole('link', { name: 'Draghi rossi' })).toBeVisible();

	await list.getByRole('button', { name: 'Elimina Draghi rossi' }).click();
	await expect(page.getByText(/Nessuna ricerca salvata/)).toBeVisible();
});
