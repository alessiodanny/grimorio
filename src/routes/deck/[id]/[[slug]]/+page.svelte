<script lang="ts">
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { formatName } from '#lib/deck/format-names.ts';
	import { checkLegality } from '#lib/deck/legality.ts';
	import { deckStats } from '#lib/deck/stats.ts';
	import { EXPORT_FORMATS } from '#lib/deck/text-export.ts';
	import { missingCards } from '#lib/deck/missing.ts';
	import DeckList from '#lib/ui/DeckList.svelte';
	import MissingCards from '#lib/ui/MissingCards.svelte';
	import DeckStats from '#lib/ui/DeckStats.svelte';
	import { localized } from '#lib/ui/localized.ts';
	import { pageMeta } from '#lib/ui/seo.ts';
	import SeoHead from '#lib/ui/SeoHead.svelte';
	import { siteOrigin } from '#lib/ui/site-origin.ts';
	import { useToasts } from '#lib/ui/toast.svelte.ts';
	import type { PageProps } from './$types';
	import { DECK_TAG_LABELS } from '#lib/ui/deck-tags.ts';

	let { data, form }: PageProps = $props();

	const toasts = useToasts();
	let view: 'list' | 'images' = $state('list');

	const ready = $derived(data.loading ? null : data);
	const stats = $derived(ready ? deckStats(ready.entries) : null);
	const legality = $derived(ready ? checkLegality(ready.deck.format, ready.entries) : null);
	const missing = $derived(ready?.owned ? missingCards(ready.entries, ready.owned) : null);
	const date = $derived(new Intl.DateTimeFormat(getLocale(), { dateStyle: 'long' }));
	const commanders = $derived(
		ready?.entries.filter((e) => e.board === 'commander' && e.card).map((e) => e.card!.name) ?? []
	);
	const meta = $derived.by(() => {
		if (!ready || !stats) return null;
		const { deck, owner } = ready;
		const format = deck.format ? formatName(deck.format) : '';
		const count = stats.counts.main + stats.counts.commander;
		const text = {
			title: deck.format
				? m.deck_title({ name: deck.name, format, author: owner.displayName })
				: m.deck_title_no_format({ name: deck.name, author: owner.displayName }),
			description:
				deck.description.replace(/\s+/g, ' ').slice(0, 150) ||
				(commanders.length
					? m.deck_description_commander({
							format: format || 'Magic',
							author: owner.displayName,
							commander: commanders.join(' & '),
							count
						})
					: m.deck_description_default({
							format: format || 'Magic',
							author: owner.displayName,
							count
						}))
		};
		const base = pageMeta(`/deck/${deck.id}/${deck.slug}`, getLocale(), siteOrigin(), text);
		// fase 12: un deck pubblico ha la sua anteprima; la versione cambia con il deck
		if (deck.visibility === 'public')
			return {
				...base,
				ogImage: `${siteOrigin()}/${getLocale()}/deck/${deck.id}/og.jpg?v=${Date.parse(deck.updatedAt)}`,
				ogImageWide: true
			};
		return { ...base, ogImage: ready.cover ?? base.ogImage };
	});

	/** fase 12: la condivisione del telefono quando c'è (WhatsApp, Telegram…), altrimenti il link copiato. */
	async function share() {
		const url = location.href.split('?')[0];
		if (navigator.share) {
			try {
				await navigator.share({ title: document.title, url });
				return;
			} catch (err) {
				// closed by the user: nothing to do; anything else falls back to copying
				if ((err as DOMException).name === 'AbortError') return;
			}
		}
		await navigator.clipboard.writeText(url);
		toasts.show(m.deck_link_copied());
	}

	/** fase 5: l'ottimizzatore d'acquisto parte dalla lista del deck (le mancanti per il proprietario). */
	const buyHref = (id: string) => `${resolve(localized('/buy'))}?deck=${id}`;
	const exportHref = (id: string, format: string) =>
		`${resolve(localized(`/deck/${id}/export`))}?format=${format}`;
	const EXPORT_LABELS = {
		arena: m.deck_export_arena,
		mtgo: m.deck_export_mtgo,
		plain: m.deck_export_plain
	};
	const button =
		'rounded border border-border bg-surface px-3 py-1.5 text-sm font-medium hover:border-accent hover:text-accent';
	const tab =
		'rounded px-2 py-1 text-sm aria-pressed:bg-surface aria-pressed:text-text text-text-2';
</script>

<SeoHead {meta} />
<svelte:head>
	{#if ready && ready.deck.visibility === 'private'}
		<meta name="robots" content="noindex" />
	{/if}
	{#if data.loading}
		<meta name="robots" content="noindex" />
	{/if}
</svelte:head>

{#if !ready}
	<h1 class="text-2xl font-semibold">{data.name}</h1>
	<p class="mt-4 text-text-2">{m.decks_loading()}</p>
{:else}
	{@const deck = ready.deck}
	<header class="flex flex-wrap items-start gap-x-6 gap-y-3">
		<div class="mr-auto min-w-0">
			<h1 class="text-2xl font-semibold break-words">{deck.name}</h1>
			<p class="mt-1 text-sm text-text-2">
				{deck.format ? formatName(deck.format) : m.decks_no_format()} ·
				{m.deck_by({ name: ready.owner.displayName })} ·
				{m.deck_updated({ date: date.format(new Date(deck.updatedAt)) })}
				{#if deck.visibility === 'private'}· {m.decks_private()}{/if}
			</p>
			{#if deck.tags.length}
				<ul class="mt-2 flex flex-wrap gap-1.5" aria-label={m.editor_tags()}>
					{#each deck.tags as tag (tag)}
						<li>
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() più la query -->
							<a
								class="rounded-full border border-border px-2.5 py-0.5 text-xs text-text-2 hover:border-accent hover:text-accent"
								href="{resolve(localized('/community'))}?tag={tag}">{DECK_TAG_LABELS[tag]()}</a
							>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
		<div class="flex flex-wrap items-center gap-2">
			{#if ready.isOwner}
				<a class={button} href={resolve(localized(`/deck/${deck.id}/edit`))}>{m.deck_edit()}</a>
			{:else if ready.signedIn}
				<form method="POST" action="?/copy">
					<button class={button}>{m.deck_copy()}</button>
				</form>
			{/if}
			{#if !missing || missing.copies > 0}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() in buyHref, più la query -->
				<a class={button} href={buyHref(deck.id)}
					>{missing && missing.copies > 0 ? m.buy_deck_link_missing() : m.buy_deck_link()}</a
				>
			{/if}
			<a class={button} href={resolve(localized(`/deck/${deck.id}/budget`))}
				>{m.budget_deck_link()}</a
			>
			<a class={button} href={resolve(localized(`/deck/${deck.id}/prova`))}>{m.trial_link()}</a>
			<details class="relative">
				<summary class="{button} cursor-pointer list-none [&::-webkit-details-marker]:hidden"
					>{m.deck_export()}</summary
				>
				<ul
					class="absolute right-0 z-20 mt-1 w-44 rounded border border-border bg-surface p-1 shadow-lg"
				>
					{#each EXPORT_FORMATS as format (format)}
						<li>
							<!-- eslint-disable svelte/no-navigation-without-resolve -- resolve() in exportHref, più la query -->
							<a
								class="block rounded px-3 py-1.5 text-sm hover:bg-bg hover:text-accent"
								href={exportHref(deck.id, format)}
								download
								data-sveltekit-reload>{EXPORT_LABELS[format]()}</a
							>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
						</li>
					{/each}
				</ul>
			</details>
			{#if deck.visibility === 'public'}
				<button type="button" class={button} onclick={share}>{m.deck_share()}</button>
			{/if}
		</div>
	</header>
	{#if form?.limit}
		<p role="alert" class="mt-3 text-sm">{m.decks_limit({ max: form.max })}</p>
	{/if}

	{#if deck.description}
		<p class="mt-4 max-w-3xl whitespace-pre-line text-text-2">{deck.description}</p>
	{/if}

	<div class="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
		<div class="min-w-0">
			{#if ready.entries.length}
				<div class="mb-3 flex gap-1" role="group" aria-label={m.deck_export()}>
					<button
						type="button"
						class={tab}
						aria-pressed={view === 'list'}
						onclick={() => (view = 'list')}>{m.deck_view_list()}</button
					>
					<button
						type="button"
						class={tab}
						aria-pressed={view === 'images'}
						onclick={() => (view = 'images')}>{m.deck_view_images()}</button
					>
				</div>
				{#if missing && ready.affiliate}
					<div class="mb-4">
						<MissingCards
							{missing}
							affiliate={ready.affiliate}
							filename={`${ready.deck.slug}-missing.txt`}
						/>
					</div>
				{/if}
				<DeckList entries={ready.entries} {view} owned={ready.owned} />
			{:else}
				<p class="text-text-2">{m.deck_empty()}</p>
			{/if}
		</div>
		{#if stats && legality}
			<aside aria-label={m.deck_stats()}>
				<h2 class="sr-only">{m.deck_stats()}</h2>
				<DeckStats {stats} {legality} format={deck.format} />
			</aside>
		{/if}
	</div>
{/if}
