import { expect, test, type Locator, type Page } from '@playwright/test';
import { ACCENTS } from '../../src/lib/ui/accent.ts';

/** Apre una pagina e aspetta che sia idratata (prima di allora tastiera e form non rispondono). */
async function open(page: Page, path: string) {
	await page.goto(path);
	await expect(page.locator('html')).toHaveAttribute('data-hydrated', '');
}

const searchBox = (page: Page) =>
	page.getByRole('combobox', { name: /^(Cerca carte|Search cards)$/ });

/** Scrive la query nella barra e preme Invio. */
async function search(page: Page, query: string) {
	const box = searchBox(page);
	await box.fill(query);
	await box.press('Enter');
}

/** La barra di ricerca della barra in alto (fase 9): nome diverso da quella della pagina. */
const navBox = (page: Page) =>
	page.getByRole('combobox', { name: /^(Cerca una carta|Search for a card)$/ });

const resultsList = (page: Page) => page.getByRole('listbox', { name: /^(Risultati|Results)$/ });
const rows = (page: Page) => resultsList(page).getByRole('option');
const selectedRow = (page: Page) => resultsList(page).locator('[role=option][aria-selected=true]');
const rowName = (row: Locator) => row.locator('span').first();

/** Il colore calcolato di `--accent` e quello di `hex`, nella stessa forma (`rgb(...)`). */
async function accents(page: Page, hex: string) {
	return await page.evaluate((expected) => {
		const probe = document.createElement('i');
		probe.style.color = expected;
		document.body.append(probe);
		const normalized = getComputedStyle(probe).color;
		probe.remove();
		return {
			actual: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
			expected: normalized
		};
	}, hex);
}

test('/ reindirizza a /it o /en secondo Accept-Language', async ({ browser, baseURL }) => {
	for (const [locale, path] of [
		['it-IT', '/it'],
		['en-US', '/en'],
		['de-DE', '/en']
	]) {
		const context = await browser.newContext({ baseURL, locale });
		const page = await context.newPage();
		await page.goto('/');
		expect(new URL(page.url()).pathname).toBe(path);
		await expect(page.locator('h1')).toBeVisible();
		await context.close();
	}
});

test('dalla home la ricerca apre la vista divisa con i risultati', async ({ page }) => {
	await open(page, '/it');
	await search(page, 't:creature c:r');

	await expect(page).toHaveURL(/\/it\/search\?q=t%3Acreature\+c%3Ar$/);
	await expect(resultsList(page)).toBeVisible();
	await expect(page.getByRole('complementary', { name: 'Anteprima della carta' })).toBeVisible();
	await expect(rows(page).first()).toBeVisible();
	await expect(selectedRow(page)).toHaveCount(1);
});

test('j sposta la selezione e l’anteprima, Invio apre la carta, Esc torna ai risultati', async ({
	page
}) => {
	await open(page, '/it/search?q=t%3Acreature+c%3Ar');
	const preview = page.getByRole('complementary', { name: 'Anteprima della carta' });
	const previewName = preview.getByRole('heading', { level: 2 }).getByRole('link');
	const [first, second, third] = [0, 1, 2].map((i) => rowName(rows(page).nth(i)));
	await expect(rows(page).nth(2)).toBeVisible();
	await expect(selectedRow(page)).toContainText((await first.textContent()) ?? '');

	// Il primo `j` può arrivare prima che i gestori siano attivi: si ripete finché la selezione si sposta.
	await expect(async () => {
		await page.keyboard.press('j');
		await expect(rows(page).nth(1)).toHaveAttribute('aria-selected', 'true', { timeout: 500 });
	}).toPass();
	await expect(previewName).toHaveText((await second.textContent())!.trim());

	await page.keyboard.press('j');
	await expect(rows(page).nth(2)).toHaveAttribute('aria-selected', 'true');
	const name = (await third.textContent())!.trim();
	await expect(previewName).toHaveText(name);

	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(/\/it\/card\/[^/]+\/[^/]+/);
	await expect(page.getByRole('heading', { level: 1 })).toContainText(name);

	await page.keyboard.press('Escape');
	await expect(page).toHaveURL(/\/it\/search\?q=t%3Acreature\+c%3Ar$/);
	await expect(resultsList(page)).toBeVisible();
});

test('la ricerca per nome italiano mostra il nome stampato', async ({ page }) => {
	await open(page, '/it');
	await search(page, 'fulmine');

	await expect(page).toHaveURL(/\/it\/search\?q=fulmine$/);
	const first = rows(page).first();
	await expect(first).toContainText('Fulmine');
	await expect(first.locator('[title="Lightning Bolt"]')).toHaveCount(1);
});

test('un errore di sintassi mostra il messaggio e sottolinea la barra', async ({ page }) => {
	await open(page, '/it');
	const box = searchBox(page);
	await box.fill('(t:elf');

	await expect(box).toHaveAttribute('aria-invalid', 'true');
	const message = page.locator(`#${await box.getAttribute('aria-describedby')}`);
	await expect(message).toContainText('Errore:');
	const underlined = page.locator('form[role=search] .hl-error').first();
	await expect(underlined).toBeVisible();
	await expect(underlined).toHaveCSS('text-decoration-line', 'underline');
	await expect(underlined).toHaveCSS('text-decoration-style', 'wavy');
});

test('errori e avvisi della query sono nella lingua della pagina', async ({ page }) => {
	await open(page, '/en');
	const box = searchBox(page);
	await box.fill('(t:elf');
	const message = page.locator(`#${await box.getAttribute('aria-describedby')}`);
	await expect(message).toHaveText('Error: Unclosed parenthesis');

	await open(page, '/en/search?q=tpye%3Aelf');
	await expect(page.getByRole('list', { name: 'Search warnings' })).toHaveText(
		'Warning: Unknown key: tpye. Did you mean type?'
	);
});

test('una pagina inesistente è un 404 nella lingua della pagina', async ({ page }) => {
	for (const [path, heading] of [
		['/en/nope', 'Page not found'],
		['/it/nope', 'Pagina non trovata'],
		['/it/card/zzz/999', 'Carta non trovata']
	]) {
		const res = await page.goto(path);
		expect(res?.status(), path).toBe(404);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
	}
});

test('le parentesi quadre nell’indirizzo non rompono la pagina', async ({ page }) => {
	// I browser lasciano [ e ] così come sono nella query; gli scanner chiedono percorsi come /[slug].
	const search = await page.goto('/it/search?q=o:[bolt]');
	expect(search?.status()).toBe(200);
	await expect(
		page.getByRole('navigation', { name: 'Lingua' }).getByRole('link', { name: 'English' })
	).toHaveAttribute('href', '/en/search?q=o:%5Bbolt%5D');

	expect((await page.goto('/it/[slug]'))?.status()).toBe(404);
});

test('il selettore lingua porta alla stessa pagina in inglese', async ({ page }) => {
	await open(page, '/it/search?q=t%3Acreature');
	await expect(page.locator('html')).toHaveAttribute('lang', 'it');
	await expect(searchBox(page)).toHaveAttribute('aria-label', 'Cerca carte');

	await page
		.getByRole('navigation', { name: 'Lingua' })
		.getByRole('link', { name: 'English' })
		.click();

	await expect(page).toHaveURL(/\/en\/search\?q=t%3Acreature$/);
	await expect(page.locator('html')).toHaveAttribute('lang', 'en');
	await expect(searchBox(page)).toHaveAttribute('aria-label', 'Search cards');
	await expect(page.getByRole('navigation', { name: 'Language' })).toBeVisible();
});

test('con c:c l’accento è argento (--accent calcolato)', async ({ page }) => {
	await open(page, '/it');
	const neutral = await accents(page, ACCENTS.neutral);
	expect(neutral.actual).toBe(neutral.expected);

	await search(page, 'c:c');
	await expect(page).toHaveURL(/\/it\/search\?q=c%3Ac$/);
	// L'accento si anima in 200 ms: si aspetta il valore finale.
	await expect
		.poll(async () => {
			const { actual, expected } = await accents(page, ACCENTS.colorless);
			return actual === expected;
		})
		.toBe(true);
	expect(ACCENTS.colorless).not.toBe(ACCENTS.neutral);
});

test('il pannello filtri scrive t:<tipo> nella barra e aggiorna i risultati', async ({ page }) => {
	await open(page, '/en/search?q=c%3Ar');
	await expect(rows(page).filter({ hasText: 'Lightning Bolt' })).toHaveCount(1);

	await page.getByRole('button', { name: 'Filters' }).click();
	await page.getByRole('group', { name: 'Search filters' }).getByLabel('Creature').check();

	await expect(searchBox(page)).toHaveValue(/t:creature/);
	await expect(page).toHaveURL(/q=[^&]*t%3Acreature/);
	await expect(rows(page).filter({ hasText: 'Shivan Dragon' })).toHaveCount(1);
	await expect(rows(page).filter({ hasText: 'Lightning Bolt' })).toHaveCount(0);
});

test('il footer cita Scryfall e la Fan Content Policy', async ({ page }) => {
	await open(page, '/it');
	const footer = page.getByRole('contentinfo');
	await expect(footer.getByRole('link', { name: 'Scryfall' })).toHaveAttribute(
		'href',
		'https://scryfall.com'
	);
	await expect(footer.getByRole('link', { name: 'Fan Content Policy' })).toBeVisible();
	await expect(footer).toContainText('Scryfall');
	await expect(footer).toContainText('Fan Content Policy');
});

test('? apre le scorciatoie da tastiera, Esc le chiude', async ({ page }) => {
	await open(page, '/it/search?q=t:creature');
	await page.locator('body').click({ position: { x: 5, y: 5 } });
	await page.keyboard.press('?');
	const dialog = page.getByRole('dialog', { name: 'Scorciatoie da tastiera' });
	await expect(dialog).toBeVisible();
	await expect(dialog).toContainText('Apri la carta selezionata');
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
});

test('dal footer si arriva alla pagina privacy', async ({ page }) => {
	await open(page, '/en');
	await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click();
	await expect(page).toHaveURL(/\/en\/privacy$/);
	await expect(page.getByRole('heading', { level: 1, name: 'Privacy' })).toBeVisible();
	// con l'accesso attivo (provider finto negli e2e) la privacy parla dei cookie di profilazione
	await expect(page.getByRole('main')).toContainText('no tracking cookies');
});

test('la tabella delle stampe ha una miniatura per riga e l’anteprima al passaggio del mouse', async ({
	page
}) => {
	await open(page, '/it/card/fdc/163');
	const section = page.getByRole('region', { name: 'Stampe' });
	const bodyRows = section.locator('tbody tr');
	expect(await bodyRows.count()).toBeGreaterThanOrEqual(2);
	for (const row of await bodyRows.all()) {
		await expect(
			row.locator('td').first().locator('img[src*="/small/"], [data-no-image]')
		).toHaveCount(1);
	}
	// la miniatura si vede davvero: la colonna è stretta, ma l'immagine tiene i suoi 30 px
	const thumb = bodyRows.nth(1).locator('td').first().locator('img');
	expect((await thumb.boundingBox())?.width).toBe(30);
	const preview = page.getByTestId('printing-preview');
	await expect(preview).toHaveCount(0);

	// lo scorrimento che porta la riga sullo schermo chiude l'anteprima (§3): si ripassa finché resta
	await bodyRows.nth(1).scrollIntoViewIfNeeded();
	await expect(async () => {
		await page.mouse.move(0, 0);
		await bodyRows.nth(1).hover();
		await expect(preview).toBeVisible({ timeout: 500 });
	}).toPass();
	await expect(preview).toHaveAttribute('src', /\/small\//);
	await page.mouse.move(0, 0);
	await expect(preview).toHaveCount(0);

	const link = bodyRows.nth(1).getByRole('link');
	await link.focus();
	await expect(preview).toBeVisible();
	await link.blur();
	await expect(preview).toHaveCount(0);
});

test('la pagina carta mostra i prezzi Cardmarket e CardTrader', async ({ page }) => {
	await open(page, '/it/card/fdc/163');
	const prices = page.getByRole('region', { name: 'Prezzi' });
	await expect(prices.getByRole('rowheader', { name: 'Cardmarket' })).toBeVisible();
	await expect(prices.getByRole('row', { name: /^Cardmarket minimo/ })).toContainText('€');
	await expect(prices.getByRole('row', { name: /^CardTrader \(EN\)/ })).toContainText('NM da');
	await expect(prices).toContainText('aggiornato il');
	const shops = page.getByRole('region', { name: 'Compra e consulta' });
	await expect(shops.getByRole('link', { name: /^Cardmarket/ })).toHaveAttribute(
		'href',
		'https://www.cardmarket.com/it/Magic/Products?idProduct=910585'
	);
});

test("la pagina carta mostra l'andamento del prezzo, con i dati in tabella", async ({ page }) => {
	await open(page, '/it/card/fdc/163');
	const history = page.getByRole('region', { name: 'Andamento del prezzo' });
	// the e2e prices are a single day: no trend yet
	await expect(history.getByTestId('price-trend')).toHaveText(
		'La tendenza compare con almeno 7 giorni di storico.'
	);
	const legend = history.getByRole('listitem');
	await expect(legend.filter({ hasText: 'Cardmarket, trend' })).toBeVisible();
	await expect(legend.filter({ hasText: 'CardTrader, minimo Near Mint (EN)' })).toBeVisible();
	await expect(history.getByRole('slider')).toHaveAttribute(
		'aria-valuetext',
		/Cardmarket, trend: .*€/
	);
	await history.getByRole('button', { name: '30 giorni' }).click();
	await expect(history.getByRole('button', { name: '30 giorni' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	await history.getByText('Mostra i dati').click();
	await expect(history.getByRole('table').getByRole('row')).toHaveCount(2);
});

test('senza copie Near Mint CardTrader dice "Nessuna offerta"', async ({ page }) => {
	await open(page, '/it/card/clb/781');
	const prices = page.getByRole('region', { name: 'Prezzi' });
	await expect(prices.getByRole('row', { name: /^CardTrader \(EN\)/ })).toContainText(
		'Nessuna offerta'
	);
});

test("ct< dalla barra filtra per il prezzo CardTrader e l'anteprima mostra i negozi", async ({
	page
}) => {
	await open(page, '/it');
	await search(page, 'ct<1.2');
	await expect(rows(page).first()).toBeVisible();
	await expect(page.getByTestId('preview-shops')).toContainText('CardTrader da');

	await search(page, 'ct<0.5');
	await expect(page.getByText('Nessuna carta trovata')).toBeVisible();
});

const naturalBox = (page: Page) =>
	page.getByRole('combobox', {
		name: /^(Descrivi le carte che cerchi|Describe the cards you are looking for)$/
	});

test('linguaggio naturale: la frase diventa una ricerca, con il riquadro sopra i risultati', async ({
	page
}) => {
	await open(page, '/en');
	await page.getByRole('button', { name: 'Natural language' }).click();
	await naturalBox(page).fill('red dragons');
	await naturalBox(page).press('Enter');

	await expect(page).toHaveURL(/\/en\/search\?q=t%3Adragon%20c%3Ar&ai=red%20dragons/);
	const banner = page.getByTestId('nl-banner');
	await expect(banner).toContainText('red dragons');
	await expect(banner).toContainText('t:dragon c:r');
	await expect(banner).toContainText('Red dragons.');
	await expect(rows(page).filter({ hasText: 'Shivan Dragon' })).toHaveCount(1);
	// the bar keeps the phrase while in natural mode
	await expect(naturalBox(page)).toHaveValue('red dragons');

	await banner.getByRole('button', { name: 'Edit the search' }).click();
	await expect(page.getByRole('button', { name: 'Syntax' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	await expect(searchBox(page)).toHaveValue('t:dragon c:r');
});

test('linguaggio naturale: una frase impossibile mostra un avviso e non cambia pagina', async ({
	page
}) => {
	await open(page, '/it');
	await page.getByRole('button', { name: 'Linguaggio naturale' }).click();
	await naturalBox(page).fill('le carte più forti');
	await naturalBox(page).press('Enter');

	const toast = page.getByTestId('toast');
	await expect(toast).toContainText('giudizio sulla forza delle carte');
	await expect(page).toHaveURL(/\/it$/);
	await page.keyboard.press('Escape');
	await expect(toast).toBeHidden();
});

test('dalla pagina carta la barra in alto apre i risultati', async ({ page }) => {
	await open(page, '/it/card/fdc/163');
	await navBox(page).fill('t:instant');
	await navBox(page).press('Enter');

	await expect(page).toHaveURL(/\/it\/search\?q=t%3Ainstant$/);
	await expect(navBox(page)).toHaveCount(0);
	await expect(searchBox(page)).toHaveValue('t:instant');
});

test('in home e nei risultati la barra in alto non c’è', async ({ page }) => {
	await open(page, '/it');
	await expect(navBox(page)).toHaveCount(0);
	await open(page, '/it/search?q=c%3Ar');
	await expect(navBox(page)).toHaveCount(0);
});

test('/ porta alla barra in alto, Esc toglie il cursore senza tornare ai risultati', async ({
	page
}) => {
	await open(page, '/it/search?q=t%3Acreature+c%3Ar');
	await expect(selectedRow(page)).toHaveCount(1);
	await expect(async () => {
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL(/\/it\/card\//, { timeout: 500 });
	}).toPass();
	const cardUrl = page.url();

	await page.keyboard.press('/');
	await expect(navBox(page)).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(navBox(page)).not.toBeFocused();
	expect(page.url()).toBe(cardUrl);

	await page.keyboard.press('Escape');
	await expect(page).toHaveURL(/\/it\/search\?q=t%3Acreature\+c%3Ar$/);
});

test('/ sulla pagina di un set porta alla barra in alto', async ({ page }) => {
	await open(page, '/it/sets/fdc');
	await page.keyboard.press('/');
	await expect(navBox(page)).toBeFocused();
});

test('la barra in alto si svuota cambiando pagina', async ({ page }) => {
	await open(page, '/it/card/fdc/163');
	await navBox(page).fill('fulmine');
	const suggestions = page.locator('header').getByRole('listbox');
	await expect(suggestions.getByRole('option').first()).toBeVisible();
	await page
		.getByRole('region', { name: 'Stampe' })
		.locator('tbody tr')
		.nth(1)
		.getByRole('link')
		.click();
	await expect(page).not.toHaveURL(/\/fdc\/163$/);
	await expect(navBox(page)).toHaveValue('');
	// i suggerimenti della pagina di prima non tornano con la barra vuota
	await page.keyboard.press('/');
	await expect(navBox(page)).toBeFocused();
	await expect(navBox(page)).toHaveAttribute('aria-expanded', 'false');
	await expect(suggestions).toBeHidden();
});

test('l’anteprima da tastiera resta quando Tab fa scorrere la pagina', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 420 });
	await open(page, '/it/card/fdc/163');
	const link = page
		.getByRole('region', { name: 'Stampe' })
		.locator('tbody tr')
		.last()
		.getByRole('link');
	await link.focus(); // il browser porta la riga sullo schermo: la pagina scorre
	await page.waitForFunction(() => scrollY > 0);
	await page.waitForTimeout(200);
	await expect(page.getByTestId('printing-preview')).toBeVisible();
});

test('sui telefoni stretti la lente non copre il logo e la riga in alto non va a capo', async ({
	page
}) => {
	await page.setViewportSize({ width: 320, height: 700 });
	await open(page, '/it');
	const header = page.locator('body header').first();
	const homeHeight = (await header.boundingBox())!.height;
	await open(page, '/it/card/fdc/163');
	expect((await header.boundingBox())!.height).toBe(homeHeight);
	const logo = (await page.getByRole('link', { name: 'Tapped, pagina iniziale' }).boundingBox())!;
	const lens = (await page.getByRole('button', { name: 'Cerca', exact: true }).boundingBox())!;
	expect(lens.x).toBeGreaterThanOrEqual(logo.x + logo.width);
});

test('Esc sulla × chiude la barra senza tornare ai risultati', async ({ page }) => {
	await open(page, '/it/search?q=t%3Acreature+c%3Ar');
	await expect(selectedRow(page)).toHaveCount(1);
	await expect(async () => {
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL(/\/it\/card\//, { timeout: 500 });
	}).toPass();
	const cardUrl = page.url();
	await page.setViewportSize({ width: 375, height: 812 });
	await page.getByRole('button', { name: 'Cerca', exact: true }).click();
	const close = page.getByRole('button', { name: 'Chiudi la ricerca' });
	await close.focus();
	await page.keyboard.press('Escape');
	await expect(navBox(page)).toBeHidden();
	await page.waitForTimeout(300);
	expect(page.url()).toBe(cardUrl);
});

test('errori della sintassi nella barra in alto: messaggio sotto, barra in alto della stessa altezza', async ({
	page
}) => {
	await open(page, '/it/card/fdc/163');
	const header = page.locator('body header').first();
	const before = (await header.boundingBox())!.height;
	await navBox(page).fill('(t:elf');
	await navBox(page).press('Escape'); // chiude i suggerimenti, il cursore resta
	await navBox(page).focus();
	const message = page.locator(`#${await navBox(page).getAttribute('aria-describedby')}`);
	await expect(message).toBeVisible();
	await expect(message).toContainText('Errore:');
	expect((await header.boundingBox())!.height).toBe(before);

	const styles = await navBox(page).evaluate((input) => {
		const overlay = input.parentElement!.querySelector('[aria-hidden=true]')!;
		const pick = (el: Element) => {
			const s = getComputedStyle(el);
			return [s.paddingLeft, s.paddingTop, s.fontSize, s.lineHeight, s.fontFamily];
		};
		return { input: pick(input), overlay: pick(overlay) };
	});
	expect(styles.overlay).toEqual(styles.input);
});

test('sul telefono la lente apre la barra e la × la chiude', async ({ page }) => {
	await page.setViewportSize({ width: 375, height: 812 });
	await open(page, '/it/card/fdc/163');
	await expect(navBox(page)).toBeHidden();

	await page.getByRole('button', { name: 'Cerca', exact: true }).click();
	await expect(navBox(page)).toBeVisible();
	await expect(navBox(page)).toBeFocused();
	await page.getByRole('button', { name: 'Chiudi la ricerca' }).click();
	await expect(navBox(page)).toBeHidden();

	await page.getByRole('button', { name: 'Cerca', exact: true }).click();
	await navBox(page).fill('t:instant');
	await navBox(page).press('Enter');
	await expect(page).toHaveURL(/\/it\/search\?q=t%3Ainstant$/);
});

test('linguaggio naturale dalla barra in alto', async ({ page }) => {
	await open(page, '/en');
	await page.getByRole('button', { name: 'Natural language' }).click();
	await open(page, '/en/card/fdc/163');
	await naturalBox(page).fill('red dragons');
	await naturalBox(page).press('Enter');
	await expect(page).toHaveURL(/\/en\/search\?q=t%3Adragon%20c%3Ar&ai=red%20dragons/);
});

test('i risultati mostrano il prezzo Cardmarket nelle tre viste, e niente senza prezzo', async ({
	page
}) => {
	for (const view of ['split', 'grid', 'text']) {
		await open(page, `/it/search?q=${encodeURIComponent('t:instant')}&view=${view}`);
		const price = page.locator('[data-price]').first();
		await expect(price, view).toBeVisible();
		await expect(price, view).toContainText('€');
	}
	// the printing shown for Lightning Bolt (slc 83) has no Cardmarket price in the e2e data
	await open(page, `/it/search?q=${encodeURIComponent('lightning bolt')}&view=text`);
	await expect(page.getByRole('link', { name: 'Lightning Bolt' })).toBeVisible();
	await expect(page.locator('[data-price]')).toHaveCount(0);
});
