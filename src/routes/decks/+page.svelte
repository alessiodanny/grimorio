<script lang="ts">
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { formatName } from '#lib/deck/format-names.ts';
	import { localized } from '#lib/ui/localized.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const date = $derived(new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium' }));
	const euro = $derived(new Intl.NumberFormat(getLocale(), { style: 'currency', currency: 'EUR' }));
	const button =
		'rounded border border-border bg-surface px-3 py-1.5 text-sm font-medium hover:border-accent hover:text-accent';
</script>

<svelte:head>
	<title>{m.decks_title()} · {m.app_name()}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="flex flex-wrap items-center gap-3">
	<h1 class="mr-auto text-2xl font-semibold">{m.decks_title()}</h1>
	<form method="POST" action="?/create">
		<button class={button}>{m.decks_new()}</button>
	</form>
	<a class={button} href={resolve(localized('/decks/import'))}>{m.decks_import()}</a>
</div>
{#if form?.limit}
	<p role="alert" class="mt-3 text-sm">{m.decks_limit({ max: data.max })}</p>
{/if}
{#if data.loading}
	<p class="mt-3 text-sm text-text-2">{m.decks_loading()}</p>
{/if}

{#if data.decks.length === 0}
	<p class="mt-8 text-text-2">{m.decks_empty()}</p>
{:else}
	<ul class="mt-6 divide-y divide-border border-y border-border">
		{#each data.decks as deck (deck.id)}
			<li class="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-3">
				<a
					class="font-medium hover:text-accent"
					href={resolve(localized(`/deck/${deck.id}/${deck.slug}`))}>{deck.name}</a
				>
				<span class="text-sm text-text-2"
					>{deck.format ? formatName(deck.format) : m.decks_no_format()}</span
				>
				<span class="text-sm text-text-2">{m.decks_cards({ count: deck.count })}</span>
				{#if deck.legal !== null}
					<span
						class="rounded border px-1.5 text-xs {deck.legal
							? 'border-[#4f7a3a] text-[#a8d08d]'
							: 'border-[#a24848] text-[#ff8a80]'}"
						>{deck.legal ? m.deck_legal() : m.deck_not_legal()}</span
					>
				{/if}
				{#if deck.price}
					<span class="text-sm text-text-2 tabular-nums">{euro.format(deck.price.cm)}</span>
				{/if}
				<span class="text-xs text-text-2"
					>{deck.visibility === 'public' ? m.decks_public() : m.decks_private()}</span
				>
				<span class="ml-auto text-xs text-text-2"
					>{m.decks_updated({ date: date.format(new Date(deck.updatedAt)) })}</span
				>
			</li>
		{/each}
	</ul>
{/if}
