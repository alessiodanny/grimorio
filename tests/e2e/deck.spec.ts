import { expect, test, type Browser, type Page } from '@playwright/test';

/** Apre una pagina e aspetta che sia idratata. */
async function open(page: Page, path: string) {
	await page.goto(path);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
}

/** Entra con il provider finto come `id` e torna a `next`. */
async function signIn(page: Page, id: string, next = '/it') {
	await page.goto(`/auth/fake?next=${encodeURIComponent(next)}`);
	await page.locator('input[name=code]').fill(`${id}:${id[0].toUpperCase()}${id.slice(1)}`);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((url) => url.pathname === next);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
}

/** Un utente nuovo per ogni test: i test girano in parallelo sullo stesso database. */
const uniqueId = (name: string) =>
	`${name}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function newDeckInEditor(page: Page): Promise<string> {
	await open(page, '/it/decks');
	await page.getByRole('button', { name: 'Nuovo deck' }).click();
	await page.waitForURL(/\/it\/deck\/[0-9A-Za-z]{10}\/edit$/);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	return page.url().match(/\/deck\/([0-9A-Za-z]{10})\//)![1];
}

test('accesso dall’intestazione e uscita', async ({ page }) => {
	await open(page, '/it/sets');
	await page.getByRole('link', { name: 'Accedi', exact: true }).click();
	await page.getByRole('link', { name: 'Continua con Fake' }).click();
	await page.locator('input[name=code]').fill(`${uniqueId('ann')}:Ann`);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL('**/it/sets');
	const menu = page.locator('header summary', { hasText: 'A' });
	await expect(menu).toHaveAttribute('aria-label', 'Menu di Ann');
	await menu.click();
	await page.getByRole('button', { name: 'Esci' }).click();
	await expect(page.getByRole('link', { name: 'Accedi', exact: true })).toBeVisible();
});

test('un deck dalla ricerca dell’editor e dai risultati', async ({ page }) => {
	await signIn(page, uniqueId('bea'));
	const deckId = await newDeckInEditor(page);

	const box = page.getByRole('combobox', { name: 'Cerca carte' });
	await box.fill('Lightning Bolt');
	await box.press('Escape');
	await box.press('Enter');
	await page.getByRole('button', { name: 'Aggiungi Lightning Bolt', exact: true }).click();
	const more = page.getByRole('button', { name: 'Una copia in più di Lightning Bolt' });
	for (let i = 0; i < 3; i++) await more.click();
	await page.getByRole('combobox', { name: 'Sposta Lightning Bolt' }).selectOption('side');
	await expect(page.getByRole('region', { name: 'Sideboard' })).toContainText('Lightning Bolt');
	await expect(page.getByText('Salvato')).toBeVisible();

	// dai risultati della ricerca, con il "+" sulle immagini
	await open(page, '/it/search?q=Counterspell&view=grid');
	await page.getByLabel('Aggiungi Counterspell a un deck').first().click();
	await page.getByRole('button', { name: 'Nuovo deck', exact: true }).first().click();
	await expect(page.getByText(/Counterspell: una copia aggiunta a «Nuovo deck»/)).toBeVisible();

	await open(page, `/it/deck/${deckId}/nuovo-deck`);
	const side = page.getByRole('region', { name: 'Sideboard' });
	await expect(side).toContainText('Lightning Bolt');
	await expect(side).toContainText('4');
});

test('import da testo con una riga sconosciuta', async ({ page }) => {
	await signIn(page, uniqueId('cal'));
	await open(page, '/it/decks/import');
	await page.getByLabel('Nome').fill('Burn');
	await page.getByLabel('Lista').fill('4 Lightning Bolt\n1 Carta Inventata\n\n2 Counterspell');
	await page.getByRole('button', { name: 'Anteprima' }).click();
	await expect(page.getByText('Riga 2: «1 Carta Inventata», carta non trovata')).toBeVisible();
	await expect(page.getByText('Mazzo: 4')).toBeVisible();
	await page.getByRole('button', { name: 'Crea il deck' }).click();
	await page.waitForURL(/\/it\/deck\/[0-9A-Za-z]{10}\/burn$/);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Burn');
	await expect(page.getByRole('region', { name: 'Mazzo' })).toContainText('Lightning Bolt');
	await expect(page.getByRole('region', { name: 'Sideboard' })).toContainText('Counterspell');
});

/** Una pagina in un contesto nuovo, senza cookie. */
async function fresh(browser: Browser) {
	const context = await browser.newContext({ extraHTTPHeaders: { 'x-e2e-proto': 'http' } });
	return { context, page: await context.newPage() };
}

test('deck pubblico per tutti, privato per nessun altro; export; cancellazione', async ({
	page,
	browser
}) => {
	await signIn(page, uniqueId('dan'));
	const deckId = await newDeckInEditor(page);
	const box = page.getByRole('combobox', { name: 'Cerca carte' });
	await box.fill('Lightning Bolt');
	await box.press('Escape');
	await box.press('Enter');
	await page.getByRole('button', { name: 'Aggiungi Lightning Bolt', exact: true }).click();
	await expect(
		page.getByRole('button', { name: 'Una copia in più di Lightning Bolt' })
	).toBeVisible();
	const url = `/it/deck/${deckId}/nuovo-deck`;

	// privato: un altro utente riceve un 404
	const bob = await fresh(browser);
	await signIn(bob.page, uniqueId('bob'));
	expect((await bob.page.goto(url))?.status()).toBe(404);

	// pubblico: chiunque lo vede, senza pulsante Modifica e senza ricevere cookie
	await page.getByLabel('Visibilità').selectOption('public');
	await expect(page.getByText('Salvato')).toBeVisible();
	const guest = await fresh(browser);
	const response = await guest.page.goto(url);
	expect(response?.status()).toBe(200);
	expect(response?.headers()['set-cookie']).toBeUndefined();
	await expect(guest.page.getByRole('heading', { level: 1 })).toHaveText('Nuovo deck');
	await expect(guest.page.getByRole('link', { name: 'Modifica' })).toHaveCount(0);
	expect(await guest.context.cookies()).toEqual([]);

	// export Arena
	await open(page, url);
	await page.getByText('Esporta', { exact: true }).click();
	const download = page.waitForEvent('download');
	await page.getByRole('link', { name: 'MTG Arena' }).click();
	const file = await (await download).path();
	const { readFile } = await import('node:fs/promises');
	expect(await readFile(file, 'utf8')).toBe('Deck\n1 Lightning Bolt\n');

	// cancellazione dell'account: il deck pubblico sparisce
	await open(page, '/it/account');
	// the account has other checkboxes now (fase 10 §7.5): the one of the deletion
	await page.locator('section[aria-labelledby=delete-heading]').getByRole('checkbox').check();
	await page.getByRole('button', { name: "Cancella l'account" }).click();
	await expect(page.getByText('Account cancellato, con tutti i tuoi dati.')).toBeVisible();
	expect((await guest.page.goto(url))?.status()).toBe(404);

	await bob.context.close();
	await guest.context.close();
});
