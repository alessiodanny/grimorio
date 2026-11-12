<script lang="ts">
	import { asset, resolve } from '$app/paths';
	import type { AssetPath } from '$app/types';
	import { formatName } from '#lib/deck/format-names.ts';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { CommunityDeck } from '#lib/server/pages/community.ts';
	import { DECK_TAG_LABELS } from './deck-tags.ts';
	import { localized } from './localized.ts';

	/** A public deck in the community list and on the home page (spec fase 12 §4). */
	let { deck }: { deck: CommunityDeck } = $props();

	const money = $derived(
		new Intl.NumberFormat(getLocale(), { style: 'currency', currency: 'EUR' })
	);
	const dateFormat = $derived(new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium' }));
	const symbol = (letter: string) => asset(`/symbols/${letter}.svg` as AssetPath);
</script>

<a
	href={resolve(localized(`/deck/${deck.id}/${deck.slug}`))}
	class="block h-full overflow-hidden rounded-lg border border-border hover:border-accent"
>
	{#if deck.cover}
		<img
			src={deck.cover}
			alt=""
			loading="lazy"
			width="626"
			height="457"
			class="aspect-[2/1] w-full bg-surface object-cover"
		/>
	{:else}
		<div class="aspect-[2/1] w-full bg-surface"></div>
	{/if}
	<div class="p-3">
		<h3 class="truncate font-semibold">{deck.name}</h3>
		<p class="mt-0.5 truncate text-xs text-text-2">
			{deck.format ? formatName(deck.format) : m.decks_no_format()} · {m.community_by({
				author: deck.author
			})}
		</p>
		<div class="mt-2 flex items-center justify-between gap-2 text-sm">
			<span class="flex gap-1" aria-label={m.community_identity()}>
				{#each deck.identity.split('') as letter (letter)}
					<img src={symbol(letter)} alt={letter} class="size-5" />
				{/each}
			</span>
			<span class="text-xs text-text-2 tabular-nums"
				>{m.community_cards({ count: deck.count })} · {money.format(deck.price)}</span
			>
		</div>
		{#if deck.tags.length}
			<p class="mt-2 flex flex-wrap gap-1">
				{#each deck.tags as tag (tag)}
					<span class="rounded-full border border-border px-2 py-0.5 text-xs text-text-2"
						>{DECK_TAG_LABELS[tag]()}</span
					>
				{/each}
			</p>
		{/if}
		<p class="mt-2 text-xs text-text-2">
			{m.deck_updated({ date: dateFormat.format(new Date(deck.updatedAt)) })}
		</p>
	</div>
</a>
