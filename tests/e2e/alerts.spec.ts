import { expect, test } from '@playwright/test';
import postgres from 'postgres';

/** The alert centre (fase 10 §7): the bell, the page, the settings, the installable site. */

test('avvisi: campanella, pagina, impostazioni', async ({ page }) => {
	const id = `alrt${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
	await page.goto(`/auth/fake?next=${encodeURIComponent('/it')}`);
	await page.locator('input[name=code]').fill(`${id}:Avvisata`);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL('**/it');
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	await expect(page.getByRole('link', { name: 'Avvisi', exact: true })).toBeVisible();

	// what the nightly step leaves: one alert for this user
	const sql = postgres(process.env.E2E_DATABASE_URL!, { max: 1 });
	try {
		await sql`
			INSERT INTO notifications (user_id, kind, payload)
			SELECT a.user_id, 'wishlist', ${JSON.stringify({
				kind: 'wishlist',
				wishId: 1,
				name: 'Lightning Bolt',
				priceCents: 180,
				anyPrinting: true,
				set: null,
				cn: null
			})}::jsonb
			FROM accounts a WHERE a.provider = 'fake' AND a.provider_user_id = ${id}`;
	} finally {
		await sql.end();
	}

	await page.reload();
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	const bell = page.getByTestId('alert-bell');
	await expect(bell).toHaveAttribute('aria-label', 'Avvisi: 1 non letto');
	await expect(bell).toContainText('1');
	// passing over the bell does not mark the alerts read (no preload of the page)
	await bell.hover();
	await page.waitForTimeout(500);
	await page.reload();
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	await expect(bell).toHaveAttribute('aria-label', 'Avvisi: 1 non letto');
	await bell.click();
	await page.waitForURL('**/it/notifications');
	await expect(page.getByTestId('alerts')).toContainText(
		'Lightning Bolt: 1,80 € su CardTrader, sotto la tua soglia'
	);
	await expect(page.getByTestId('alerts')).toContainText('Nuovo');
	await expect(bell).toHaveAttribute('aria-label', 'Avvisi');

	// moving on inside the site (no full reload), the bell stays at 0
	await page.getByRole('link', { name: 'Apri la lista dei desideri' }).click();
	await page.waitForURL('**/it/wishlist');
	await expect(page.getByTestId('alert-bell')).toHaveAttribute('aria-label', 'Avvisi');
	await page.goto('/it');
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	await expect(page.getByTestId('alert-bell')).toHaveAttribute('aria-label', 'Avvisi');

	await page.goto('/it/account');
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	const wishlist = page.getByLabel('Soglie della lista dei desideri');
	await expect(wishlist).toBeChecked();
	await wishlist.uncheck();
	await page.getByRole('region', { name: 'Avvisi' }).getByRole('button', { name: 'Salva' }).click();
	await expect(page.getByText('Salvato.')).toBeVisible();
	await page.reload();
	await expect(page.getByLabel('Soglie della lista dei desideri')).not.toBeChecked();
	// without VAPID keys there is no push button
	await expect(page.getByTestId('push-toggle')).toHaveCount(0);
});

test('il sito installabile: manifest e service worker', async ({ request }) => {
	const manifest = await (await request.get('/manifest.webmanifest')).json();
	expect(manifest).toMatchObject({ name: 'Tapped', display: 'standalone' });
	expect(manifest.icons).toHaveLength(3);
	for (const icon of manifest.icons) expect((await request.get(icon.src)).status()).toBe(200);
	const sw = await request.get('/service-worker.js');
	expect(sw.status()).toBe(200);
	expect(await sw.text()).not.toMatch(/addEventListener\(\s*["']fetch["']/);
});
