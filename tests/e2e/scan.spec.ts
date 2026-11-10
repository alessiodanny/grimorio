import { expect, test, type Page } from '@playwright/test';
import postgres from 'postgres';

/**
 * The card scan (fase 10 parte H): a burst of photos read by the fake reader, which answers from the
 * photo's width (tests/fixtures/scan), then confirmed to the collection and to a deck.
 */

test.use({
	permissions: ['camera'],
	launchOptions: {
		args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']
	}
});

const fixture = (name: string) => `tests/fixtures/scan/${name}`;

async function signIn(page: Page, name: string): Promise<string> {
	const id = `scan${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
	await page.goto(`/auth/fake?next=${encodeURIComponent('/it/scan')}`);
	await page.locator('input[name=code]').fill(`${id}:${name}`);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL('**/it/scan');
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	return id;
}

async function upload(page: Page, ...files: string[]) {
	await page.locator('input[type=file]').setInputFiles(files.map(fixture));
}

const rows = (page: Page) => page.getByTestId('scan-row');
const row = (page: Page, state: string) =>
	page.locator(`[data-testid=scan-row][data-state=${state}]`);

async function query<T extends Record<string, unknown>>(
	run: (sql: postgres.Sql) => Promise<T[]>
): Promise<T[]> {
	const sql = postgres(process.env.E2E_DATABASE_URL!, { max: 1 });
	try {
		return await run(sql);
	} finally {
		await sql.end();
	}
}

const userOf = (id: string) => (sql: postgres.Sql) =>
	sql`SELECT user_id FROM accounts WHERE provider = 'fake' AND provider_user_id = ${id}`;

test('scansione senza account: la pagina spiega e porta al login', async ({ page }) => {
	await page.goto('/it/scan');
	await expect(page.getByText(/serve un account/)).toBeVisible();
	await expect(page.getByRole('link', { name: 'Accedi' }).last()).toHaveAttribute(
		'href',
		/\/it\/login\?next=%2Fit%2Fscan/
	);
});

test('scansione: raffica, incerta, ricerca per nome, doppioni, conferma', async ({ page }) => {
	const id = await signIn(page, 'Scanner');
	await expect(page.getByRole('heading', { name: 'Scansiona' })).toBeVisible();

	await upload(page, 'w301.jpg', 'w302.jpg', 'w640.jpg');
	await expect(rows(page)).toHaveCount(3);
	await expect(row(page, 'reading')).toHaveCount(0);

	const sol = row(page, 'recognized');
	await expect(sol).toContainText('Sol Ring');
	await expect(sol).toContainText('FDC 286 · EN');
	await expect(sol).toContainText('Riconosciuta');
	await expect(page.getByTestId('scan-announce')).toContainText(
		/: (Riconosciuta|Incerta|Non riconosciuta)/
	);

	const bolt = row(page, 'uncertain');
	await expect(bolt).toContainText('Incerta: scegli la stampa');
	await expect(bolt.getByTestId('scan-candidate')).toHaveCount(3);
	await bolt.getByTestId('scan-candidate').first().click();
	await expect(row(page, 'recognized')).toHaveCount(2);

	// the unrecognized row: search by name, pick the printing, and it joins the first Sol Ring
	const unknown = row(page, 'unrecognized');
	await expect(unknown).toContainText('Non riconosciuta: cerca per nome');
	await unknown.getByPlaceholder('Nome della carta').fill('Sol Ring');
	await unknown.getByRole('button', { name: 'Cerca' }).click();
	const pick = page.getByRole('button', { name: 'Scegli FDC 286 (EN)' });
	await pick.click();
	await expect(rows(page)).toHaveCount(2);
	await expect(
		row(page, 'recognized').filter({ hasText: 'Sol Ring' }).locator('input[type=number]')
	).toHaveValue('2');
	await expect(page.getByTestId('scan-total')).toContainText('3 carte');
	await expect(page.getByTestId('scan-announce')).toContainText('Sol Ring: Riconosciuta');

	// the list survives a reload
	await page.reload();
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	await expect(rows(page)).toHaveCount(2);

	await page.getByRole('button', { name: 'Aggiungi alla collezione' }).first().click();
	await page
		.getByTestId('scan-finish')
		.getByRole('button', { name: 'Aggiungi alla collezione' })
		.click();
	await expect(page.getByText('Carte aggiunte alla collezione: 3.')).toBeVisible();
	await expect(page.getByText('Nessuna carta ancora')).toBeVisible();

	const collection = await query(
		(sql) => sql`
			SELECT c.card_name, c.quantity FROM collection_items c
			WHERE c.user_id = (${userOf(id)(sql)}) ORDER BY c.card_name`
	);
	expect(collection).toEqual([
		{ card_name: 'Lightning Bolt', quantity: 1 },
		{ card_name: 'Sol Ring', quantity: 2 }
	]);

	// the camera: the permission is already there, so it starts by itself; two shots in a row
	await expect(page.getByRole('button', { name: 'Usa la fotocamera' })).toHaveCount(0);
	const shoot = page.getByRole('button', { name: 'Scatta' });
	await expect(shoot).toBeEnabled();
	await shoot.click();
	await shoot.click();
	await expect(rows(page)).toHaveCount(2);
	await page.getByRole('button', { name: "Svuota l'elenco" }).click();
	await page.getByRole('button', { name: 'Svuota', exact: true }).click();
	await expect(rows(page)).toHaveCount(0);

	// the user menu
	await page.getByLabel('Menu di Scanner').click();
	await expect(page.getByRole('link', { name: 'Scansiona', exact: true })).toBeVisible();
});

test('scansione verso un deck, anche nella collezione', async ({ page }) => {
	const id = await signIn(page, 'Mazzista');
	const created = await page.request.post('/api/me/decks', { data: { name: 'Scansioni' } });
	expect(created.ok()).toBe(true);
	const deckId = (await created.json()).deck.id as string;
	await page.reload();
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');

	await upload(page, 'w301.jpg', 'w303.jpg');
	await expect(row(page, 'recognized')).toHaveCount(2);
	await expect(
		row(page, 'recognized').filter({ hasText: 'TRC 499' }).getByRole('checkbox')
	).toBeChecked();

	await page.getByRole('button', { name: 'Aggiungi a un deck' }).click();
	const finish = page.getByTestId('scan-finish');
	await expect(finish).toContainText('Il foil non passa al deck');
	await expect(
		finish.getByRole('checkbox', { name: 'Aggiungi anche alla collezione' })
	).toBeChecked();
	await finish.getByRole('button', { name: 'Aggiungi al deck' }).click();
	await expect(page.getByText('Carte aggiunte a Scansioni: 2.')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Apri il deck' })).toHaveAttribute(
		'href',
		new RegExp(`/it/deck/${deckId}$`)
	);

	const main = await query(
		(sql) =>
			sql`SELECT card_name, quantity FROM deck_cards WHERE deck_id = ${deckId} AND board = 'main'`
	);
	expect(main).toEqual([{ card_name: 'Sol Ring', quantity: 2 }]);
	const collection = await query(
		(sql) => sql`
			SELECT finish, quantity FROM collection_items
			WHERE user_id = (${userOf(id)(sql)}) ORDER BY finish`
	);
	expect(collection).toEqual([
		{ finish: 'foil', quantity: 1 },
		{ finish: 'nonfoil', quantity: 1 }
	]);
});

test('la fotocamera si spegne in background e quando la perde, e si riaccende al ritorno', async ({
	page
}) => {
	await signIn(page, 'Notturno');
	const shoot = page.getByRole('button', { name: 'Scatta' });
	await expect(shoot).toBeEnabled();

	const visibility = (hidden: boolean) =>
		page.evaluate((value) => {
			Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
			document.dispatchEvent(new Event('visibilitychange'));
		}, hidden);
	await visibility(true);
	await expect(shoot).toHaveCount(0);
	expect(await page.evaluate(() => document.querySelector('video'))).toBeNull();
	await visibility(false);
	await expect(shoot).toBeEnabled();

	// another app takes the camera: the track ends, and the page offers to start it again
	await page.evaluate(() =>
		(document.querySelector('video')!.srcObject as MediaStream)
			.getVideoTracks()[0]
			.dispatchEvent(new Event('ended'))
	);
	await expect(shoot).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Usa la fotocamera' })).toBeVisible();
});
