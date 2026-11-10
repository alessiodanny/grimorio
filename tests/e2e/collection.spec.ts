import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, path: string) {
	await page.goto(path);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
}

/** Entra con il provider finto come un utente nuovo e torna a `next`. */
async function signIn(page: Page, next: string) {
	const id = `col${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
	await page.goto(`/auth/fake?next=${encodeURIComponent(next)}`);
	await page.locator('input[name=code]').fill(`${id}:Collector`);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((url) => url.pathname === next);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
}

test('collezione: import, ricerca, scheda carta, risultati, carte mancanti, svuota', async ({
	page
}) => {
	await signIn(page, '/it/collection/import');

	// anteprima, poi import (il file resta scelto)
	await page.setInputFiles('input[type=file]', 'tests/fixtures/collection/manabox.csv');
	await page.getByRole('button', { name: 'Anteprima' }).click();
	await expect(page.getByText('Formato riconosciuto: ManaBox')).toBeVisible();
	await expect(page.getByText('4 righe, 8 copie da importare.')).toBeVisible();
	await page.getByRole('button', { name: 'Importa', exact: true }).click();
	await page.waitForURL('**/it/collection');
	await expect(page.getByText('Importate 8 copie.')).toBeVisible();
	await expect(page.getByText('8 copie', { exact: true })).toBeVisible();

	// il valore nel tempo (fase 10 §5): solo Sol Ring ha un mese di storico Cardmarket
	const value = page.getByRole('region', { name: 'Valore nel tempo' });
	await expect(value.getByText(/^Valore di oggi: /)).toBeVisible();
	await expect(
		value.getByRole('listitem').filter({ hasText: 'Le tue carte di oggi ai prezzi di allora' })
	).toBeVisible();
	await expect(value.getByRole('listitem').filter({ hasText: 'Valore reale' })).toBeVisible();
	await expect(value.getByText('Calcolato su 2 carte di 8.')).toBeVisible();
	await expect(value.getByRole('link', { name: 'Sol Ring' })).toBeVisible();
	const change = value.getByTestId('value-change');
	const at90 = await change.textContent();
	await value.getByRole('button', { name: '30 giorni' }).click();
	await expect(change).not.toHaveText(at90!);

	// la barra in alto c'è anche qui (fase 9), con un altro nome; `/` porta a lei
	const navBox = page.getByRole('combobox', { name: 'Cerca una carta' });
	await expect(navBox).toBeVisible();
	await page.keyboard.press('/');
	await expect(navBox).toBeFocused();
	await navBox.press('Escape');

	// ricerca dentro la collezione con la sintassi di sempre
	const box = page.getByRole('combobox', { name: 'Cerca carte' });
	await box.fill('t:creature');
	await box.press('Escape');
	await box.press('Enter');
	await expect(page.getByText('1 righe')).toBeVisible();
	await expect(
		page.getByRole('link', { name: 'Delver of Secrets // Insectile Aberration' })
	).toBeVisible();

	// la scheda carta: +1 alla riga di questa stampa
	await open(page, '/it/card/fdc/163');
	const inCollection = page.getByRole('region', { name: 'Nella collezione' });
	await expect(inCollection).toContainText(/Normale · en · NM/i); // la lingua è maiuscola solo nel CSS
	await inCollection.getByRole('button', { name: 'Una copia in più di Lightning Bolt' }).click();
	await expect(inCollection.getByText('5', { exact: true })).toBeVisible();

	// i risultati segnano le carte possedute
	await open(page, '/it/search?q=Lightning+Bolt&view=grid');
	await expect(page.getByText('Ne hai 6').first()).toBeVisible();
	// sopra l'immagine, non sopra il prezzo che la griglia mostra sotto (fase 10 §4.2)
	await open(page, '/it/search?q=Delver+of+Secrets&view=grid');
	const ownedLabel = page.getByText(/^Ne hai \d+$/).first();
	const owned = page.locator('li', { has: ownedLabel }).first();
	const price = owned.locator('[data-price]');
	await expect(price).toBeVisible();
	const labelBox = (await ownedLabel.boundingBox())!;
	const priceBox = (await price.boundingBox())!;
	expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(priceBox.y);

	// un deck con una carta che manca
	await open(page, '/it/decks/import');
	// «Prova» is the trial-hand page next to the slug (fase 10 §6.1): the slug is `deck`
	await page.getByLabel('Nome').fill('Prova');
	await page.getByLabel('Lista').fill('4 Lightning Bolt\n2 Counterspell');
	await page.getByRole('button', { name: 'Crea il deck' }).click();
	await page.waitForURL(/\/it\/deck\/[0-9A-Za-z]{10}\/deck$/);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	const missing = page.getByText(/^Mancano 2 carte, circa/);
	await expect(missing).toBeVisible();
	await missing.click();
	const download = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Esporta le mancanti' }).click();
	expect(await readFile(await (await download).path(), 'utf8')).toBe('2 Counterspell\n');

	// svuota
	await open(page, '/it/collection');
	await page.getByRole('checkbox').check();
	await page.getByRole('button', { name: 'Svuota la collezione' }).click();
	await expect(page.getByText(/La collezione è vuota/)).toBeVisible();
});

test('un file sopra i 512 KB passa (BODY_SIZE_LIMIT), uno sopra i 10 MB no', async ({
	page,
	baseURL
}) => {
	await signIn(page, '/it/collection/import');
	// `Origin` come lo manda un browser: SvelteKit rifiuta i form multipart da un'altra origine (CSRF)
	const send = (text: string) =>
		page.request.post('/api/me/collection/import', {
			headers: { origin: baseURL! },
			multipart: { file: { name: 'big.csv', mimeType: 'text/csv', buffer: Buffer.from(text) } }
		});
	// ~700 KB: oltre il limite di default di adapter-node, sotto il nostro
	const big = 'Quantity,Name\n' + '1,Lightning Bolt\n'.repeat(42_000);
	const ok = await send(big);
	expect(ok.status()).toBe(200);
	expect(await ok.json()).toMatchObject({ status: 'preview', preview: { rows: 1, copies: 9999 } });
	expect((await send('x'.repeat(11 * 1024 * 1024))).status()).toBe(413);
	// e senza `Origin` la richiesta non arriva nemmeno alla route
	const forged = await page.request.post('/api/me/collection/import', {
		multipart: { file: { name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from('1,Sol Ring') } }
	});
	expect(forged.status()).toBe(403);
});
