<script lang="ts">
	import { page } from '$app/state';
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale, localizeHref } from '#lib/paraglide/runtime.js';
	import { localized, pathOf } from '#lib/ui/localized.ts';
	import AddToDeck from '#lib/ui/AddToDeck.svelte';
	import CollectionBox from '#lib/ui/CollectionBox.svelte';
	import WishBox from '#lib/ui/WishBox.svelte';
	import CardImage from '#lib/ui/CardImage.svelte';
	import {
		allPrintingsPath,
		displayName,
		displayType,
		externalLinks,
		faceViews,
		LEGAL_CLASS,
		legalityRows,
		rarityKey
	} from '#lib/ui/card-page.ts';
	import ManaCost from '#lib/ui/ManaCost.svelte';
	import PriceChart from '#lib/ui/PriceChart.svelte';
	import PriceTable from '#lib/ui/PriceTable.svelte';
	import RulesText from '#lib/ui/RulesText.svelte';
	import { PREVIEW, previewTop } from '#lib/ui/hover-preview.ts';
	import { powerToughness, cardPath, smallImage, type LegalStatus } from '#lib/ui/results.ts';
	import { keyToAction } from '#lib/ui/keyboard.ts';
	import { cardMeta } from '#lib/ui/seo.ts';
	import SeoHead from '#lib/ui/SeoHead.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	/** «Desidero» without an account: the login, then back to this card (fase 10 §8). */
	const wishLoginHref = $derived(
		`${resolve(localized('/login'))}?next=${encodeURIComponent(localizeHref(pathOf(page.url)))}`
	);

	const locale = $derived(getLocale());
	const legalLabel: Record<LegalStatus, () => string> = {
		legal: m.legal_legal,
		not_legal: m.legal_not_legal,
		restricted: m.legal_restricted,
		banned: m.legal_banned
	};
	const rarityLabel = {
		common: m.rarity_common,
		uncommon: m.rarity_uncommon,
		rare: m.rarity_rare,
		mythic: m.rarity_mythic,
		special: m.rarity_special,
		bonus: m.rarity_bonus
	};

	const detail = $derived(data.state === 'ok' ? data.detail : null);
	const meta = $derived(data.state === 'ok' ? cardMeta(data.detail, locale, data.origin) : null);
	const faces = $derived(detail ? faceViews(detail) : []);
	const links = $derived(detail ? externalLinks(detail) : null);

	const money = (value: number | null, currency: 'EUR' | 'USD') =>
		value === null
			? '–'
			: new Intl.NumberFormat(locale, { style: 'currency', currency }).format(value);
	const pt = $derived(detail ? powerToughness(detail) : '');

	// Esc torna ai risultati (specifica §8.5), ma solo se si arriva da lì: altrimenti non c'è dove tornare.
	let fromResults = false;
	afterNavigate(({ from }) => {
		fromResults = from?.route.id === '/search';
	});

	function onkeydown(event: KeyboardEvent) {
		if (event.defaultPrevented || !fromResults) return;
		const target = event.target instanceof HTMLElement ? event.target : null;
		if (target?.closest('dialog')) return; // l'elenco delle scorciatoie è aperto
		const targetIsInput =
			!!target && (target.matches('input, textarea, select') || target.isContentEditable);
		const action = keyToAction({
			key: event.key,
			targetIsInput,
			modifier: event.ctrlKey || event.metaKey || event.altKey
		});
		if (action.type === 'escape' && !targetIsInput) history.back();
	}

	/**
	 * Anteprima di una stampa accanto alla sua riga, col mouse o col focus da tastiera (fase 9 §3). Un'immagine
	 * fissa fuori dalla tabella, che così non si sposta; sul telefono restano le miniature.
	 */
	let preview = $state<{ src: string; top: number; left: number } | null>(null);
	/** Da quale riga viene l'anteprima e come: scorrendo, quella del focus segue la riga, quella del mouse sparisce. */
	let previewFrom: { row: HTMLTableRowElement; image: string; by: 'mouse' | 'focus' } | null = null;
	function showPreview(row: HTMLTableRowElement, image: string | null, by: 'mouse' | 'focus') {
		if (!image) return;
		const thumb = row.cells[0].getBoundingClientRect();
		preview = {
			src: smallImage(image),
			top: previewTop(row.getBoundingClientRect(), innerHeight),
			left: thumb.right + PREVIEW.margin
		};
		previewFrom = { row, image, by };
	}
	function hidePreview() {
		preview = null;
		previewFrom = null;
	}
	// Tab su una riga fuori schermo fa scorrere la pagina: l'anteprima del focus resta e si sposta con la riga.
	function onscroll() {
		const from = previewFrom;
		if (from?.by === 'focus' && from.row.contains(document.activeElement))
			showPreview(from.row, from.image, 'focus');
		else hidePreview();
	}
</script>

<svelte:window {onkeydown} {onscroll} />

<SeoHead meta={detail ? meta : null} />

{#if data.state === 'loading' || !detail || !links}
	<section role="status">
		<h1 class="text-xl font-semibold">{m.results_loading()}</h1>
		<p class="mt-1 text-text-2">{m.results_loading_hint()}</p>
	</section>
{:else}
	{@const printing = detail.printing}
	<article class="grid gap-8 md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
		<div class="md:sticky md:top-6 md:self-start">
			{#key printing.id}
				<CardImage
					image={printing.image}
					names={{
						front: displayName(detail),
						back: faces[1]?.printed?.name ?? faces[1]?.oracle.name ?? displayName(detail)
					}}
				/>
			{/key}
		</div>

		<div class="min-w-0 space-y-8">
			<header>
				<h1 class="flex flex-wrap items-baseline justify-between gap-x-3 text-2xl font-semibold">
					<span>{displayName(detail)}</span>
					<ManaCost cost={detail.manaCost} />
				</h1>
				{#if displayName(detail) !== detail.name}
					<p class="text-text-2">{detail.name}</p>
				{/if}
				<p class="mt-1 text-text-2">
					{displayType(detail)}{#if pt}<span class="ml-2 text-text">{pt}</span>{/if}
				</p>
				{#if page.data.user}
					<!-- la stampa che si sta guardando diventa quella della riga del deck (fase 4 §6.2) -->
					<div class="mt-3">
						<AddToDeck
							card={{ oracleId: detail.oracleId, name: detail.name, printingId: printing.id }}
						/>
					</div>
				{/if}
			</header>
			{#if data.collection}
				{#key printing.id}
					<CollectionBox
						oracleId={detail.oracleId}
						name={detail.name}
						printingId={printing.id}
						finishes={printing.finishes}
						lang={printing.lang}
						initial={data.collection.here}
						otherCopies={data.collection.otherCopies}
					/>
				{/key}
			{/if}
			{#if data.wishes}
				{#key printing.id}
					<WishBox
						oracleId={detail.oracleId}
						printingId={printing.id}
						printing={{ set: printing.set, cn: printing.cn, lang: printing.lang }}
						finishes={data.wishFinishes}
						initial={data.wishes}
					/>
				{/key}
			{:else if !page.data.user}
				<p class="text-sm">
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() più la query -->
					<a class="font-medium text-accent hover:underline" href={wishLoginHref}
						>{m.wish_login()}</a
					>
					<span class="text-text-2">· {m.wish_login_hint()}</span>
				</p>
			{/if}

			<section class="space-y-4">
				{#each faces as face, i (i)}
					<div
						class="grid gap-4 rounded-lg border border-border p-4 {face.printed
							? 'lg:grid-cols-2'
							: ''}"
					>
						{#if face.printed}
							<div class="border-l-2 border-accent pl-3 text-sm leading-relaxed">
								<h2 class="mb-1 text-xs text-text-2 uppercase">
									{m.card_printed_in({ lang: printing.lang.toUpperCase() })}
								</h2>
								{#if faces.length > 1}
									<p class="font-semibold">{face.printed.name ?? face.oracle.name}</p>
								{/if}
								{#if face.printed.typeLine}
									<p class="text-text-2">{face.printed.typeLine}</p>
								{/if}
								<RulesText text={face.printed.text} class="mt-2" />
							</div>
						{/if}
						<div class="text-sm leading-relaxed">
							<h2 class="mb-1 text-xs text-text-2 uppercase">{m.card_oracle_en()}</h2>
							{#if faces.length > 1}
								<p class="flex flex-wrap items-baseline justify-between gap-x-3 font-semibold">
									<span>{face.oracle.name}</span>
									<ManaCost cost={face.oracle.manaCost} />
								</p>
							{/if}
							<p class="text-text-2">{face.oracle.typeLine}</p>
							{#if face.oracle.text}
								<RulesText text={face.oracle.text} class="mt-2" />
							{:else}
								<p class="mt-2 text-text-2">{m.card_no_text()}</p>
							{/if}
						</div>
					</div>
				{/each}
			</section>

			<section aria-labelledby="details-heading">
				<h2 id="details-heading" class="sr-only">{m.card_details()}</h2>
				<dl class="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
					<div>
						<dt class="text-xs text-text-2 uppercase">{m.card_set()}</dt>
						<dd>{printing.set.toUpperCase()} · {printing.cn}</dd>
					</div>
					<div>
						<dt class="text-xs text-text-2 uppercase">{m.card_rarity()}</dt>
						<dd>{rarityLabel[rarityKey(printing.rarityRank)]()}</dd>
					</div>
					<div>
						<dt class="text-xs text-text-2 uppercase">{m.card_language()}</dt>
						<dd>{printing.lang.toUpperCase()}</dd>
					</div>
					<div>
						<dt class="text-xs text-text-2 uppercase">{m.card_artist()}</dt>
						<dd>{printing.artist ?? '–'}</dd>
					</div>
					<div>
						<dt class="text-xs text-text-2 uppercase">{m.card_released()}</dt>
						<dd>{printing.released}</dd>
					</div>
					<div>
						<dt class="text-xs text-text-2 uppercase">{m.preview_prices()}</dt>
						<dd class="tabular-nums">
							{money(printing.eur, 'EUR')} · {money(printing.usd, 'USD')}
						</dd>
					</div>
				</dl>
			</section>

			<section aria-labelledby="history-heading">
				<h2 id="history-heading" class="mb-2 text-lg font-semibold">{m.history_heading()}</h2>
				<PriceChart history={data.history} lang={printing.lang} {locale} />
			</section>

			<section aria-labelledby="prices-heading">
				<h2 id="prices-heading" class="mb-2 text-lg font-semibold">{m.prices_heading()}</h2>
				<PriceTable prices={data.prices} lang={printing.lang} {locale} />
			</section>

			<section aria-labelledby="links-heading">
				<h2 id="links-heading" class="mb-2 text-lg font-semibold">{m.card_links()}</h2>
				<ul class="flex flex-wrap gap-2 text-sm">
					{#each [{ name: 'Scryfall', url: links.scryfall, sponsored: false }, { name: 'Cardmarket', url: data.shop.cardmarket, sponsored: data.shop.sponsored.cardmarket }, { name: 'CardTrader', url: data.shop.cardtrader, sponsored: data.shop.sponsored.cardtrader }] as link (link.name)}
						{#if link.url}
							<li>
								<!-- eslint-disable svelte/no-navigation-without-resolve -- link esterno a un altro sito -->
								<a
									class="inline-block rounded-lg border border-border px-3 py-1.5 hover:border-accent"
									href={link.url}
									target="_blank"
									rel={link.sponsored ? 'sponsored noopener' : 'noopener noreferrer'}
								>
									{link.name}<span class="sr-only"> ({m.card_new_tab()})</span>
								</a>
								<!-- eslint-enable svelte/no-navigation-without-resolve -->
							</li>
						{/if}
					{/each}
				</ul>
			</section>

			<section aria-labelledby="legalities-heading">
				<h2 id="legalities-heading" class="mb-2 text-lg font-semibold">
					{m.preview_legalities()}
				</h2>
				<ul class="grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-2 lg:grid-cols-3">
					{#each legalityRows(detail.legalities) as { format, status } (format)}
						<li
							class="flex justify-between gap-2 rounded-lg border px-3 py-1 {LEGAL_CLASS[status]}"
						>
							<span class="capitalize">{format}</span>
							<span>{legalLabel[status]()}</span>
						</li>
					{/each}
				</ul>
			</section>

			<section aria-labelledby="rulings-heading">
				<h2 id="rulings-heading" class="mb-2 text-lg font-semibold">{m.card_rulings()}</h2>
				{#if detail.rulings.length === 0}
					<p class="text-sm text-text-2">{m.card_no_rulings()}</p>
				{:else}
					<ul class="space-y-3 text-sm leading-relaxed">
						{#each detail.rulings as ruling, i (i)}
							<li>
								<time class="text-xs text-text-2" datetime={ruling.publishedAt}
									>{ruling.publishedAt}</time
								>
								<RulesText text={ruling.comment} />
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		</div>
	</article>

	<section aria-labelledby="printings-heading" class="mt-10">
		<h2 id="printings-heading" class="mb-2 text-lg font-semibold">{m.card_printings()}</h2>
		<p class="mb-2 text-sm text-text-2">
			{data.printings.rows.length < data.printings.total
				? m.card_printings_caption_partial({
						shown: data.printings.rows.length,
						total: data.printings.total
					})
				: m.card_printings_caption({ count: data.printings.total })}
		</p>
		<div class="overflow-x-auto rounded-lg border border-border">
			<table class="w-full min-w-[40rem] text-left text-sm">
				<thead class="bg-surface text-xs text-text-2 uppercase">
					<tr>
						<th scope="col" class="w-0 py-2 pl-3"
							><span class="sr-only">{m.card_col_image()}</span></th
						>
						<th scope="col" class="px-3 py-2">{m.card_col_set()}</th>
						<th scope="col" class="px-3 py-2">{m.card_col_number()}</th>
						<th scope="col" class="px-3 py-2">{m.card_col_rarity()}</th>
						<th scope="col" class="px-3 py-2">{m.card_col_lang()}</th>
						<th scope="col" class="px-3 py-2 text-right">{m.card_col_eur()}</th>
						<th scope="col" class="px-3 py-2 text-right">{m.card_col_usd()}</th>
						<th scope="col" class="px-3 py-2 text-right" title="Cardmarket">{m.card_col_cm()}</th>
						<th scope="col" class="px-3 py-2 text-right" title="CardTrader">{m.card_col_ct()}</th>
					</tr>
				</thead>
				<tbody>
					{#each data.printings.rows as p (p.id)}
						{@const current = p.id === printing.id}
						{@const printingHref = resolve(localized(cardPath(p)))}
						<tr
							class="border-t border-border {current ? 'bg-accent-ink' : 'hover:bg-surface'}"
							onpointerenter={(e) => {
								if (e.pointerType === 'mouse') showPreview(e.currentTarget, p.image, 'mouse');
							}}
							onpointerleave={hidePreview}
							onfocusin={(e) => {
								// solo il focus da tastiera: un tocco sul telefono non apre l'anteprima
								if (e.target instanceof HTMLElement && e.target.matches(':focus-visible'))
									showPreview(e.currentTarget, p.image, 'focus');
							}}
							onfocusout={hidePreview}
						>
							<td class="py-1 pl-3">
								{#if p.image}
									<img
										src={smallImage(p.image)}
										alt=""
										loading="lazy"
										width="30"
										height="42"
										class="block h-[42px] w-[30px] max-w-none rounded-[4.5%] bg-surface"
									/>
								{:else}
									<span
										data-no-image
										class="block h-[42px] w-[30px] rounded-[4.5%] border border-border"
									></span>
								{/if}
							</td>
							<td class="px-3 py-1.5">
								<a
									class="font-medium text-accent underline underline-offset-2"
									href={printingHref}
									aria-current={current ? 'page' : undefined}
									>{p.set.toUpperCase()}{#if current}<span class="sr-only">
											({m.card_printings_current()})</span
										>{/if}</a
								>
							</td>
							<td class="px-3 py-1.5 tabular-nums">{p.cn}</td>
							<td class="px-3 py-1.5">{rarityLabel[rarityKey(p.rarityRank)]()}</td>
							<td class="px-3 py-1.5">{p.lang.toUpperCase()}</td>
							<td class="px-3 py-1.5 text-right tabular-nums">{money(p.eur, 'EUR')}</td>
							<td class="px-3 py-1.5 text-right tabular-nums">{money(p.usd, 'USD')}</td>
							<td class="px-3 py-1.5 text-right tabular-nums">{money(p.cm, 'EUR')}</td>
							<td class="px-3 py-1.5 text-right tabular-nums">{money(p.ct, 'EUR')}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		{#if preview}
			<img
				src={preview.src}
				alt=""
				width="146"
				height="204"
				data-testid="printing-preview"
				style:top="{preview.top}px"
				style:left="{preview.left}px"
				class="pointer-events-none fixed z-10 w-36 rounded-[4.5%] shadow-lg"
			/>
		{/if}
		{#if data.printings.rows.length < data.printings.total}
			<p class="mt-3 text-sm">
				<a
					class="text-accent underline underline-offset-2"
					href={resolve(localized(allPrintingsPath(detail.name)))}
					>{m.card_printings_all({ count: data.printings.total })}</a
				>
			</p>
		{/if}
	</section>
{/if}
