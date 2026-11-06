<script lang="ts">
	import { onMount } from 'svelte';
	import { goto, invalidateAll, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { Condition } from '#lib/collection/types.ts';
	import { diagnosticMessage } from '#lib/ui/diagnostic-message.ts';
	import { localized } from '#lib/ui/localized.ts';
	import { smallImage } from '#lib/ui/results.ts';
	import CollectionValue from '#lib/ui/CollectionValue.svelte';
	import SearchBar from '#lib/ui/SearchBar.svelte';
	import TrendBadge from '#lib/ui/TrendBadge.svelte';
	import { useToasts } from '#lib/ui/toast.svelte.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const toasts = useToasts();
	const ready = $derived(data.loading ? null : data);
	let q = $derived(ready?.q ?? '');
	let view: 'list' | 'images' = $state('list');
	let busy = $state(false);

	const euro = $derived(new Intl.NumberFormat(getLocale(), { style: 'currency', currency: 'EUR' }));
	const FINISH = { nonfoil: m.finish_nonfoil, foil: m.finish_foil, etched: m.finish_etched };
	const CONDITION: Record<Condition, () => string> = {
		M: m.condition_M,
		NM: m.condition_NM,
		SP: m.condition_SP,
		MP: m.condition_MP,
		PL: m.condition_PL,
		PO: m.condition_PO
	};
	const SORTS = [
		['name', m.collection_sort_name],
		['set', m.collection_sort_set],
		['value', m.collection_sort_value],
		['date', m.collection_sort_date]
	] as const;

	/** This page with some parameters changed (`null` removes one); `page` goes back to 1 unless given. */
	function hrefWith(changes: Record<string, string | null>) {
		// una copia usa e getta per costruire un link, non stato della pagina
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const params = new URLSearchParams(page.url.search);
		if (!('page' in changes)) params.delete('page');
		for (const [k, v] of Object.entries(changes)) {
			if (v === null || v === '') params.delete(k);
			else params.set(k, v);
		}
		const query = params.toString();
		return resolve(localized(`/collection${query ? `?${query}` : ''}`));
	}

	onMount(() => {
		const imported = page.url.searchParams.get('imported');
		if (imported) {
			toasts.show(m.collection_imported({ count: Number(imported) }));
			const url = new URL(page.url.href);
			url.searchParams.delete('imported');
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- l'URL attuale, senza il parametro
			replaceState(url, page.state);
		}
	});

	async function change(row: NonNullable<typeof ready>['rows'][number], delta: number) {
		if (busy) return;
		busy = true;
		try {
			const res = await fetch(resolve('/api/me/collection/items'), {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					oracleId: row.oracleId,
					printingId: row.printingId,
					finish: row.finish,
					lang: row.lang,
					condition: row.condition,
					quantity: Math.max(0, row.quantity + delta)
				})
			});
			if (!res.ok) toasts.show(m.editor_error_generic(), { kind: 'error' });
			await invalidateAll();
		} finally {
			busy = false;
		}
	}

	const button =
		'rounded border border-border bg-surface px-3 py-1.5 text-sm font-medium hover:border-accent hover:text-accent';
	const small =
		'flex size-6 items-center justify-center rounded border border-border text-text-2 hover:border-accent hover:text-accent';
	const tab =
		'rounded px-2 py-1 text-sm aria-pressed:bg-surface aria-pressed:text-text text-text-2';
</script>

<svelte:head>
	<title>{m.collection_title()} · {m.app_name()}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="flex flex-wrap items-center gap-3">
	<h1 class="mr-auto text-2xl font-semibold">{m.collection_title()}</h1>
	<a class={button} href={resolve(localized('/scan'))}>{m.collection_scan()}</a>
	<a class={button} href={resolve(localized('/collection/import'))}>{m.collection_import()}</a>
	<details class="relative">
		<summary class="{button} cursor-pointer list-none [&::-webkit-details-marker]:hidden"
			>{m.collection_export()}</summary
		>
		<ul
			class="absolute right-0 z-20 mt-1 w-48 rounded border border-border bg-surface p-1 shadow-lg"
		>
			{#each [['tapped', m.collection_export_tapped], ['moxfield', m.collection_export_moxfield]] as const as [format, label] (format)}
				<li>
					<!-- eslint-disable svelte/no-navigation-without-resolve -- resolve() più la query -->
					<a
						class="block rounded px-3 py-1.5 text-sm hover:bg-bg hover:text-accent"
						href={`${resolve(localized('/collection/export'))}?format=${format}`}
						download
						data-sveltekit-reload>{label()}</a
					>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</li>
			{/each}
		</ul>
	</details>
</div>

{#if !ready}
	<p class="mt-4 text-text-2">{m.decks_loading()}</p>
{:else}
	<section
		class="mt-4 flex flex-wrap items-baseline gap-x-6 gap-y-1"
		aria-label={m.collection_title()}
	>
		<span class="text-lg font-semibold">{m.collection_copies({ count: ready.totals.copies })}</span>
		<span class="text-text-2">{m.collection_cards({ count: ready.totals.cards })}</span>
		<span>Cardmarket <strong class="tabular-nums">{euro.format(ready.totals.cm)}</strong></span>
		<span>CardTrader <strong class="tabular-nums">{euro.format(ready.totals.ct)}</strong></span>
	</section>
	<p class="mt-1 text-xs text-text-2">{m.collection_value_note()}</p>
	{#if ready.valueNotice}
		<p class="mt-1 text-xs text-text-2">{m.collection_value_changed()}</p>
	{/if}
	{#if ready.value && ready.totals.copies > 0}
		<CollectionValue value={ready.value} locale={getLocale()} />
	{/if}

	{#if ready.totals.copies === 0}
		<p class="mt-8 text-text-2">{m.collection_empty()}</p>
	{:else}
		<div class="mt-6" aria-label={m.collection_search_label()}>
			<SearchBar bind:value={q} onsubmit={(next) => goto(hrefWith({ q: next.trim() || null }))} />
		</div>
		{#if ready.error}
			<p role="alert" class="mt-3 text-sm text-[#ff8a80]">{diagnosticMessage(ready.error)}</p>
		{/if}
		{#each ready.warnings as warning, i (i)}
			<p class="mt-2 text-sm text-text-2">{diagnosticMessage(warning)}</p>
		{/each}

		<div class="mt-4 flex flex-wrap items-center gap-3">
			<span class="mr-auto text-sm text-text-2">{m.collection_found({ count: ready.total })}</span>
			<label class="flex items-center gap-2 text-sm">
				{m.collection_sort()}
				<select
					class="rounded border border-border bg-bg px-2 py-1"
					value={ready.sort}
					onchange={(e) =>
						goto(
							hrefWith({ sort: e.currentTarget.value === 'name' ? null : e.currentTarget.value })
						)}
				>
					{#each SORTS as [sort, label] (sort)}
						<option value={sort}>{label()}</option>
					{/each}
				</select>
			</label>
			<div class="flex gap-1" role="group">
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
		</div>

		{#if ready.rows.length === 0}
			<p class="mt-6 text-text-2">{m.collection_no_match()}</p>
		{:else if view === 'list'}
			<ul class="mt-3 divide-y divide-border border-y border-border" aria-busy={busy}>
				{#each ready.rows as row (row.printingId + row.finish + row.lang + row.condition)}
					<li class="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
						<span class="flex items-center gap-1">
							<button
								type="button"
								class={small}
								aria-label={m.collection_less({ name: row.name })}
								onclick={() => change(row, -1)}>−</button
							>
							<span class="w-8 text-center tabular-nums">{row.quantity}</span>
							<button
								type="button"
								class={small}
								aria-label={m.collection_more({ name: row.name })}
								onclick={() => change(row, 1)}>+</button
							>
						</span>
						{#if row.path}
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() con il percorso della carta -->
							<a
								class="min-w-0 flex-1 truncate font-medium hover:text-accent"
								href={resolve(localized(row.path))}>{row.name}</a
							>
						{:else}
							<span class="min-w-0 flex-1 truncate text-text-2">{row.name}</span>
						{/if}
						<span class="text-xs text-text-2 uppercase">{row.set} {row.cn}</span>
						<span class="text-xs">{FINISH[row.finish]()}</span>
						<span class="text-xs text-text-2 uppercase">{row.lang}</span>
						<span class="text-xs text-text-2" title={CONDITION[row.condition]()}
							>{row.condition}</span
						>
						<span class="w-20 text-right text-text-2 tabular-nums"
							>{row.cm !== null ? euro.format(row.cm) : '–'}</span
						>
						<span class="w-12 shrink-0 text-xs text-text-2 tabular-nums"
							>{#if row.cm !== null}<TrendBadge trend={row.trend} />{/if}</span
						>
					</li>
				{/each}
			</ul>
		{:else}
			<ul class="mt-3 grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3">
				{#each ready.rows as row (row.printingId + row.finish + row.lang + row.condition)}
					<li class="relative">
						{#if row.image}
							<img
								src={smallImage(row.image)}
								alt={row.name}
								loading="lazy"
								width="146"
								height="204"
								class="h-auto w-full rounded-[4.5%] bg-surface"
							/>
						{:else}
							<div
								class="flex aspect-[488/680] items-center justify-center rounded-[4.5%] bg-surface p-2 text-center text-sm"
							>
								{row.name}
							</div>
						{/if}
						<span
							class="absolute top-2 left-2 rounded bg-bg/85 px-1.5 text-sm font-semibold tabular-nums"
							>×{row.quantity}</span
						>
						{#if row.finish !== 'nonfoil'}
							<span class="absolute top-2 right-2 rounded bg-bg/85 px-1.5 text-xs"
								>{FINISH[row.finish]()}</span
							>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}

		{#if ready.page > 1 || ready.hasMore}
			<nav class="mt-4 flex justify-between text-sm">
				{#if ready.page > 1}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() in hrefWith -->
					<a class="hover:text-accent" href={hrefWith({ page: String(ready.page - 1) })}
						>← {m.collection_prev()}</a
					>
				{:else}<span></span>{/if}
				{#if ready.hasMore}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() in hrefWith -->
					<a class="hover:text-accent" href={hrefWith({ page: String(ready.page + 1) })}
						>{m.collection_next()} →</a
					>
				{/if}
			</nav>
		{/if}

		<form method="POST" action="?/clear" class="mt-10 flex flex-wrap items-center gap-3">
			<label class="flex items-center gap-2 text-sm">
				<input type="checkbox" name="confirm" value="yes" required />
				{m.collection_clear_confirm()}
			</label>
			<button
				class="rounded border border-danger/60 px-3 py-1.5 text-sm text-danger hover:bg-danger/10"
				>{m.collection_clear()}</button
			>
		</form>
		{#if form?.clear}
			<p role="alert" class="mt-2 text-sm">{m.collection_clear_error()}</p>
		{/if}
	{/if}
{/if}
