<script lang="ts">
	import { asset, resolve } from '$app/paths';
	import type { AssetPath } from '$app/types';
	import { page } from '$app/state';
	import { formatName } from '#lib/deck/format-names.ts';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { DECK_TAG_LABELS } from '#lib/ui/deck-tags.ts';
	import DeckCard from '#lib/ui/DeckCard.svelte';
	import { localized } from '#lib/ui/localized.ts';
	import SeoHead from '#lib/ui/SeoHead.svelte';
	import { pageMeta } from '#lib/ui/seo.ts';
	import { siteOrigin } from '#lib/ui/site-origin.ts';
	import type { PageProps } from './$types';

	/** «Deck della community» (spec fase 12 §4). */
	let { data }: PageProps = $props();

	const filters = $derived(data.filters);
	const COLORS = [
		{ letter: 'W', label: m.pip_w },
		{ letter: 'U', label: m.pip_u },
		{ letter: 'B', label: m.pip_b },
		{ letter: 'R', label: m.pip_r },
		{ letter: 'G', label: m.pip_g }
	];
	const symbol = (letter: string) => asset(`/symbols/${letter}.svg` as AssetPath);
	const meta = $derived(
		pageMeta('/community', getLocale(), siteOrigin(), {
			title: m.community_title(),
			description: m.community_description()
		})
	);
	/** The same filters on another page. */
	const pageHref = (n: number) => {
		const rest = page.url.search
			.slice(1)
			.split('&')
			.filter((part) => part && !part.startsWith('page='));
		return `${resolve(localized('/community'))}?${[...rest, `page=${n}`].join('&')}`;
	};
	const input = 'rounded border border-border bg-bg px-3 py-1.5 text-text';
	const label = 'flex flex-col gap-1 text-sm';
</script>

<SeoHead {meta} />

<article class="mx-auto max-w-6xl">
	<h1 class="text-2xl font-semibold">{m.community_title()}</h1>
	<p class="mt-2 text-sm text-text-2">{m.community_help()}</p>

	<form
		method="GET"
		class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_1fr_1fr_auto] lg:items-end"
	>
		<label class={label}>
			{m.editor_format()}
			<select name="format" class={input} value={filters.format ?? ''}>
				<option value="">{m.community_any()}</option>
				{#each data.formats as format (format)}
					<option value={format}>{formatName(format)}</option>
				{/each}
			</select>
		</label>
		<label class={label}>
			{m.editor_tags()}
			<select name="tag" class={input} value={filters.tag ?? ''}>
				<option value="">{m.community_any()}</option>
				{#each data.tags as tag (tag)}
					<option value={tag}>{DECK_TAG_LABELS[tag]()}</option>
				{/each}
			</select>
		</label>
		<fieldset class="flex flex-col gap-1 text-sm">
			<legend class="mb-1">{m.community_colors()}</legend>
			<div class="flex gap-2">
				{#each COLORS as color (color.letter)}
					<label class="cursor-pointer" title={color.label()}>
						<input
							type="checkbox"
							name="c"
							value={color.letter}
							class="peer sr-only"
							checked={filters.colors.includes(color.letter)}
						/>
						<img
							src={symbol(color.letter)}
							alt={color.label()}
							class="size-7 rounded-full opacity-45 ring-2 ring-transparent grayscale-[60%] peer-checked:opacity-100 peer-checked:ring-text peer-checked:grayscale-0 peer-focus-visible:ring-accent"
						/>
					</label>
				{/each}
			</div>
		</fieldset>
		<label class={label}>
			{m.community_max_price()}
			<input
				name="max"
				inputmode="decimal"
				autocomplete="off"
				class={input}
				value={filters.maxPrice ?? ''}
			/>
		</label>
		<label class={label}>
			{m.community_sort()}
			<select name="sort" class={input} value={filters.sort}>
				<option value="recent">{m.community_sort_recent()}</option>
				<option value="cheap">{m.community_sort_cheap()}</option>
			</select>
		</label>
		<div>
			<button
				class="w-full rounded border border-accent bg-surface px-4 py-1.5 font-medium text-accent hover:bg-bg sm:w-auto"
				>{m.community_submit()}</button
			>
		</div>
	</form>

	{#if data.loading}
		<p class="mt-8 text-text-2">{m.decks_loading()}</p>
	{:else if data.items.length === 0}
		<p class="mt-8 text-sm text-text-2">{m.community_none()}</p>
	{:else}
		<p class="mt-6 text-sm text-text-2">{m.community_count({ count: data.total })}</p>
		<ul class="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="community-decks">
			{#each data.items as d (d.id)}
				<li><DeckCard deck={d} /></li>
			{/each}
		</ul>
		{#if data.pages > 1}
			<nav
				class="mt-6 flex items-center justify-center gap-4 text-sm"
				aria-label={m.community_pages()}
			>
				{#if filters.page > 1}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() in pageHref -->
					<a class="text-accent hover:underline" href={pageHref(filters.page - 1)}
						>← {m.community_prev()}</a
					>
				{/if}
				<span class="text-text-2"
					>{m.community_page({ page: Math.min(filters.page, data.pages), pages: data.pages })}</span
				>
				{#if filters.page < data.pages}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() in pageHref -->
					<a class="text-accent hover:underline" href={pageHref(filters.page + 1)}
						>{m.community_next()} →</a
					>
				{/if}
			</nav>
		{/if}
	{/if}
</article>
