import { expect, test } from '@playwright/test';

/** Public decks (fase 12): tags in the editor, the community page, the social preview. */

const unique = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

test('un deck reso pubblico con un tag compare nella community, con la sua anteprima', async ({
	page,
	request
}) => {
	const id = unique();
	const name = `Fulmini ${id}`;
	await page.goto(`/auth/fake?next=${encodeURIComponent('/it/decks/import')}`);
	await page.locator('input[name=code]').fill(`com${id}:Carla`);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL('**/it/decks/import');
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	await page.getByLabel('Nome').fill(name);
	await page.getByLabel('Lista').fill('4 Lightning Bolt\n20 Mountain');
	await page.getByRole('button', { name: 'Crea il deck' }).click();
	await page.waitForURL(/\/it\/deck\/[0-9A-Za-z]{10}\//);
	const deckUrl = new URL(page.url());
	const deckId = deckUrl.pathname.split('/')[3];

	await page.goto(`/it/deck/${deckId}/edit`);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	await page.getByLabel('Visibilità').selectOption('public');
	await page.getByRole('button', { name: 'Burn' }).click();
	await expect(page.getByRole('button', { name: 'Burn' })).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByText('Salvato')).toBeVisible();

	await page.goto('/it/community?tag=burn');
	const card = page.getByTestId('community-decks').getByRole('link', { name: new RegExp(name) });
	await expect(card).toBeVisible();
	await expect(card).toContainText('di Carla');

	await card.click();
	await page.waitForURL(new RegExp(`/it/deck/${deckId}/`));
	const image = page.locator('meta[property="og:image"]');
	await expect(image).toHaveAttribute('content', new RegExp(`/it/deck/${deckId}/og\\.jpg`));
	const preview = await request.get(`/it/deck/${deckId}/og.jpg`);
	expect(preview.status()).toBe(200);
	expect(preview.headers()['content-type']).toBe('image/jpeg');
});
