import { expect, test, type Page } from '@playwright/test';

/**
 * L'ottimizzatore d'acquisto (fase 5) sui prezzi finti di `tests/fixtures/fake-prices.ts`: ogni carta ha una
 * copia Played a 20 centesimi da `played-shop` (Italia), che spedisce a 3 € fino a 30 € di carte.
 */

async function open(page: Page, path: string) {
	await page.goto(path);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
}

const uniqueId = (name: string) =>
	`${name}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

test('da una lista incollata al carrello migliore, con i confronti', async ({ page }) => {
	await open(page, '/it/buy');
	await page.getByLabel('Lista').fill('1 Lightning Bolt\n1 Counterspell\nUna carta che non esiste');
	await page.getByLabel('Condizione minima').selectOption({ label: 'Poor' });
	await page.getByRole('button', { name: 'Trova il carrello migliore' }).click();

	await expect(page.getByTestId('buy-total')).toHaveText(/3,40/);
	const parcels = page.getByTestId('buy-parcel');
	await expect(parcels).toHaveCount(1);
	await expect(parcels.first()).toContainText('played-shop');
	await expect(parcels.first()).toContainText('Lightning Bolt');
	await expect(parcels.first().getByRole('link', { name: 'Counterspell' })).toHaveAttribute(
		'href',
		/^https:\/\/www\.cardtrader\.com\/cards\/\d+$/
	);
	await expect(page.getByRole('heading', { name: 'Righe non riconosciute' })).toBeVisible();
	await expect(page.getByText('Una carta che non esiste')).toBeVisible();
	await expect(page.getByText('Ogni carta al prezzo più basso')).toBeVisible();
	// the form keeps what was sent
	await expect(page.getByLabel('Condizione minima')).toHaveValue('5');
});

test('una lista senza carte riconosciute dice cosa non va', async ({ page }) => {
	await open(page, '/en/buy');
	await page.getByLabel('List').fill('Nothing here');
	await page.getByRole('button', { name: 'Find the best cart' }).click();
	await expect(page.getByRole('alert')).toHaveText('No card recognized in the list.');
});

test('dal deck: la pagina parte con la lista del deck', async ({ page }) => {
	const id = uniqueId('cid');
	await page.goto(`/auth/fake?next=${encodeURIComponent('/it/decks/import')}`);
	await page.locator('input[name=code]').fill(`${id}:Cid`);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL('**/it/decks/import');
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	await page.getByLabel('Nome').fill('Burn');
	await page.getByLabel('Lista').fill('4 Lightning Bolt\n20 Mountain');
	await page.getByRole('button', { name: 'Crea il deck' }).click();
	await page.waitForURL(/\/it\/deck\/[0-9A-Za-z]{10}\//);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');

	await page.getByRole('link', { name: /^Compra le carte/ }).click();
	await page.waitForURL(/\/it\/buy\?deck=/);
	await expect(page.getByText('«Burn»')).toBeVisible();
	// basic lands are never bought
	await expect(page.getByLabel('Lista')).toHaveValue('4 Lightning Bolt');
});
