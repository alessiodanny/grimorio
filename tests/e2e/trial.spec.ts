import { expect, test, type Page } from '@playwright/test';

/**
 * The trial hand of a deck (fase 10 §6), on the cards of the `mini` fixtures: Sol Ring, Llanowar
 * Elves, Birds of Paradise and Lotus Petal make mana; Lightning Bolt and Dark Ritual do not count.
 */

const uniqueId = (name: string) =>
	`${name}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const SPELLS = [
	'Sol Ring',
	'Llanowar Elves',
	'Birds of Paradise',
	'Lightning Bolt',
	'Dark Ritual',
	'Lotus Petal'
];

async function importDeck(page: Page, name: string, list: string) {
	const id = uniqueId('trial');
	await page.goto(`/auth/fake?next=${encodeURIComponent('/it/decks/import')}`);
	await page.locator('input[name=code]').fill(`${id}:Prova`);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL('**/it/decks/import');
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	await page.getByLabel('Nome').fill(name);
	await page.getByLabel('Lista').fill(list);
	await page.getByRole('button', { name: 'Crea il deck' }).click();
	await page.waitForURL(/\/it\/deck\/[0-9A-Za-z]{10}\//);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
}

const handCards = (page: Page) => page.getByTestId('trial-hand').getByTestId('hand-card');

test('la mano di prova: mulligan, pesca, statistiche e carte chiave', async ({ page }) => {
	await importDeck(
		page,
		'Rampa',
		[...SPELLS.map((n) => `4 ${n}`), '18 Forest', '18 Island'].join('\n')
	);
	await page.getByRole('link', { name: 'Mano di prova' }).click();
	await page.waitForURL(/\/it\/deck\/[0-9A-Za-z]{10}\/prova/);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mano di prova');

	await expect(handCards(page)).toHaveCount(7);
	await page.getByRole('button', { name: 'Mulligan' }).click();
	await expect(page.getByText('Metti in fondo 1 carta')).toBeVisible();
	await handCards(page).first().click();
	await expect(handCards(page)).toHaveCount(6);
	await page.getByRole('button', { name: 'Pesca' }).click();
	await expect(page.getByTestId('trial-status')).toContainText('Turno 1');
	await expect(handCards(page)).toHaveCount(6);
	await page.getByRole('button', { name: 'Pesca' }).click();
	await expect(handCards(page)).toHaveCount(7);

	const stats = page.getByTestId('trial-stats');
	await expect(stats).toHaveAttribute('data-ms', /\d+/);
	await expect(stats).toContainText(/\d+% \(\d+ mani su \d+\)/);
	const mana = page.getByTestId('trial-mana');
	await expect(mana).toContainText('Sol Ring');
	await expect(mana).toContainText('Llanowar Elves');
	await expect(mana).not.toContainText('Lightning Bolt');

	const star = (name: string) => page.getByRole('button', { name: `Carta chiave: ${name}` });
	await star('Lightning Bolt').click();
	await expect(star('Lightning Bolt')).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByTestId('trial-keys')).toContainText('Lightning Bolt');
	await page.reload();
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	await expect(star('Lightning Bolt')).toHaveAttribute('aria-pressed', 'true');

	for (const name of ['Sol Ring', 'Llanowar Elves', 'Birds of Paradise', 'Dark Ritual']) {
		await star(name).click();
		await expect(star(name)).toHaveAttribute('aria-pressed', 'true');
	}
	await expect(star('Lotus Petal')).toBeDisabled();
});

test('si gioca una terra: sul campo, la seconda nello stesso turno è segnalata, si riporta in mano', async ({
	page
}) => {
	await importDeck(page, 'Terre', '20 Forest');
	const id = new URL(page.url()).pathname.split('/')[3];
	await page.goto(`/it/deck/${id}/prova`);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	const play = page.getByRole('button', { name: 'Gioca Forest' });
	const status = page.getByTestId('trial-status');
	const field = page.getByTestId('field-lands').getByTestId('field-card');
	const warning = page.getByText('terre giocate in questo turno');

	await expect(handCards(page)).toHaveCount(7);
	await expect(play).toHaveCount(0);
	await page.getByRole('button', { name: 'Pesca' }).click();
	await expect(status).toContainText('Turno 1');
	await expect(status).toContainText('0 terre in gioco');

	await play.first().click();
	await expect(field).toHaveCount(1);
	await expect(handCards(page)).toHaveCount(6);
	await expect(status).toContainText('1 terre in gioco');
	await expect(warning).toHaveCount(0);
	await play.first().click();
	await expect(warning).toHaveText('2 terre giocate in questo turno: la regola ne permette una.');
	await page.getByRole('button', { name: 'Riporta in mano Forest' }).first().click();
	await expect(warning).toHaveCount(0);
	await expect(field).toHaveCount(1);
	await expect(handCards(page)).toHaveCount(6);

	await page.getByRole('button', { name: 'Pesca' }).click();
	await play.first().click();
	await expect(status).toContainText('2 terre in gioco');
	await expect(warning).toHaveCount(0);

	await page.getByRole('button', { name: 'Nuova mano' }).click();
	await expect(page.getByTestId('field-card')).toHaveCount(0);
	await expect(status).toContainText('Mano iniziale');
	await expect(handCards(page)).toHaveCount(7);
});

/**
 * Spec: within 2 seconds on a mid-range phone. Chrome's CPU throttling (CDP) does not slow down the
 * Web Worker the statistics run in (same time with ×1 and ×4), so the test asks for a quarter of the
 * budget on a development machine: a mid-range phone is about 4 times slower. GitHub's shared runners,
 * with the tests in parallel, swing too much for a tighter limit (604 and 1,052 ms seen on the same
 * code): there, the spec's own 2 seconds, since a runner is no slower than a mid-range phone. The
 * engine's speed alone is checked by tests/unit/deck/trial/simulate.test.ts.
 */
const STATS_LIMIT_MS = process.env.CI ? 2000 : 500;

test('le statistiche di un deck di 100 carte entro un quarto dei 2 secondi', async ({ page }) => {
	await importDeck(
		page,
		'Cento',
		[...SPELLS.map((n) => `10 ${n}`), '20 Forest', '20 Island'].join('\n')
	);
	const id = new URL(page.url()).pathname.split('/')[3];
	await page.goto(`/it/deck/${id}/prova`);
	const stats = page.getByTestId('trial-stats');
	await expect(stats).toHaveAttribute('data-ms', /\d+/, { timeout: 30_000 });
	expect(Number(await stats.getAttribute('data-ms'))).toBeLessThan(STATS_LIMIT_MS);
});

test('un deck chiamato «Prova» si apre dal suo link', async ({ page }) => {
	await importDeck(page, 'Prova', '20 Forest');
	expect(new URL(page.url()).pathname).toMatch(/\/it\/deck\/[0-9A-Za-z]{10}\/deck$/);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Prova');
});

test('la mano si mescola solo nel browser: il server non manda una mano diversa', async ({
	page,
	browser
}) => {
	await importDeck(page, 'Diretta', [...SPELLS.map((n) => `4 ${n}`), '36 Forest'].join('\n'));
	const id = new URL(page.url()).pathname.split('/')[3];
	const cookies = await page.context().cookies();
	const plain = await browser.newContext({ javaScriptEnabled: false });
	await plain.addCookies(cookies);
	const html = await plain.newPage();
	await html.goto(`/it/deck/${id}/prova`);
	await expect(html.getByRole('heading', { level: 1 })).toHaveText('Mano di prova');
	await expect(html.getByTestId('hand-card')).toHaveCount(0);
	await plain.close();
	// loaded directly, the hand is dealt once and the status line counts its cards
	await page.goto(`/it/deck/${id}/prova`);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	await expect(handCards(page)).toHaveCount(7);
	await expect(page.getByTestId('trial-status')).toContainText('53 carte nel mazzo');
});

test('un comandante anche nel main non rompe la pagina', async ({ page }) => {
	await importDeck(
		page,
		'Doppio',
		['Commander', '1 Birds of Paradise', '', 'Deck', '1 Birds of Paradise', '40 Forest'].join('\n')
	);
	const id = new URL(page.url()).pathname.split('/')[3];
	await page.goto(`/it/deck/${id}/prova`);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
	await expect(page.getByTestId('trial-stats')).toHaveAttribute('data-ms', /\d+/);
	await expect(page.getByTestId('trial-mana')).toContainText('Birds of Paradise');
	await expect(page.getByTestId('trial-keys')).toContainText('Birds of Paradise');
});
