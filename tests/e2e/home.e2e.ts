import { expect, test } from '@playwright/test';

test('/ reindirizza a /it o /en secondo Accept-Language', async ({ browser }) => {
	for (const [acceptLanguage, path] of [
		['it-IT,it;q=0.9', '/it'],
		['en-US,en;q=0.9', '/en'],
		['de', '/en']
	]) {
		const context = await browser.newContext({
			extraHTTPHeaders: { 'accept-language': acceptLanguage }
		});
		const page = await context.newPage();
		await page.goto('/');
		expect(new URL(page.url()).pathname).toBe(path);
		await expect(page.locator('h1')).toBeVisible();
		await context.close();
	}
});

test('il selettore lingua porta alla stessa pagina nell’altra lingua', async ({ page }) => {
	await page.goto('/it');
	await expect(page.locator('html')).toHaveAttribute('lang', 'it');
	await page.getByRole('link', { name: 'English' }).click();
	await expect(page).toHaveURL(/\/en$/);
	await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});
