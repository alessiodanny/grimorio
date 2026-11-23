import { expect, test, type Page } from '@playwright/test';

/** Suggestions and reports (fase 8). The e2e server has `ADMIN_ACCOUNTS=fake:e2e-admin`. */

async function open(page: Page, path: string) {
	await page.goto(path);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
}

async function signIn(page: Page, code: string, next: string) {
	await page.goto(`/auth/fake?next=${encodeURIComponent(next)}`);
	await page.locator('input[name=code]').fill(code);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((url) => url.pathname === next);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
}

const unique = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

test("dal footer si manda un'idea; il proprietario la legge e la segna fatta", async ({
	browser
}) => {
	const message = `Un filtro per artista ${unique()}`;

	const visitor = await browser.newPage();
	await open(visitor, '/it/buy');
	await visitor.getByRole('link', { name: "Proponi un'idea" }).click();
	// one address for crawlers; the page knows where the visitor came from
	await visitor.waitForURL((url) => url.pathname === '/it/feedback' && url.search === '');
	await expect(visitor.locator('html')).toHaveAttribute('data-hydrated', '');
	await expect(visitor.getByText('Dalla pagina /it/buy')).toBeVisible();
	await visitor.getByLabel('Messaggio').fill(message);
	await visitor.getByRole('button', { name: 'Invia' }).click();
	await expect(visitor.getByRole('heading', { name: 'Grazie!' })).toBeVisible();
	await expect(visitor.getByRole('link', { name: 'Torna alla pagina di prima' })).toHaveAttribute(
		'href',
		'/it/buy'
	);
	await visitor.close();

	const owner = await browser.newPage();
	await signIn(owner, 'e2e-admin:Owner', '/it/account');
	await owner.getByRole('link', { name: 'Proposte e segnalazioni' }).click();
	await owner.waitForURL('**/it/admin/feedback');
	const item = owner.getByTestId('feedback-item').filter({ hasText: message });
	await expect(item).toContainText('senza account');
	await expect(item.getByRole('link', { name: 'da /it/buy' })).toBeVisible();
	await item.getByRole('button', { name: 'Segna fatta' }).click();
	await expect(owner.getByTestId('feedback-item').filter({ hasText: message })).toHaveCount(0);
	await owner.getByRole('link', { name: 'Tutte' }).click();
	const done = owner.getByTestId('feedback-item').filter({ hasText: message });
	await expect(done).toContainText('fatta');
	await done.getByRole('button', { name: 'Cancella' }).click();
	await expect(owner.getByTestId('feedback-item').filter({ hasText: message })).toHaveCount(0);
	await owner.close();
});

test('la pagina riservata non esiste per chi non è il proprietario', async ({ page }) => {
	expect((await page.goto('/it/admin/feedback'))?.status()).toBe(404);
	await signIn(page, `other${unique()}:Other`, '/it/account');
	await expect(page.getByRole('link', { name: 'Proposte e segnalazioni' })).toHaveCount(0);
	expect((await page.goto('/it/admin/feedback'))?.status()).toBe(404);
});
