<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import TrendBadge from '#lib/ui/TrendBadge.svelte';
	import { localized } from '#lib/ui/localized.ts';
	import type { PageProps } from './$types';

	/**
	 * The wishlist (spec fase 10 §8): thumbnail, name, printing or «any printing», finish, thresholds,
	 * the CardTrader Near Mint minimum that triggers the alerts and the Cardmarket trend beside it.
	 */
	let { data, form }: PageProps = $props();

	const money = $derived(
		new Intl.NumberFormat(getLocale(), { style: 'currency', currency: 'EUR' })
	);
	const euro = (value: number) => money.format(value);
	const dateFormat = $derived(new Intl.DateTimeFormat(getLocale(), { dateStyle: 'long' }));
	const decimal = (cents: number) =>
		(cents / 100).toFixed(2).replace('.', getLocale() === 'it' ? ',' : '.');
	const thresholds = (i: { belowCents: number | null; dropPercent: number | null }) =>
		[
			...(i.belowCents !== null ? [m.wish_below_value({ price: euro(i.belowCents / 100) })] : []),
			...(i.dropPercent !== null ? [m.wish_drop_value({ percent: i.dropPercent })] : [])
		].join(' · ') || m.wish_no_alert();

	const button =
		'rounded border border-accent bg-surface px-4 py-2 font-medium text-accent hover:bg-bg';
	const small =
		'rounded border border-border px-2 py-1 text-xs text-text-2 hover:border-accent hover:text-accent';
	const input = 'w-24 rounded border border-border bg-bg px-2 py-1 text-sm';
	const label = 'flex flex-col gap-1 text-xs text-text-2';
</script>

<svelte:head>
	<title>{m.wishlist_title()} · {m.app_name()}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<article class="mx-auto max-w-3xl">
	<h1 class="text-2xl font-semibold">{m.wishlist_title()}</h1>
	<p class="mt-2 text-sm text-text-2">{m.wishlist_help()}</p>

	{#if data.loading}
		<p class="mt-4 text-text-2">{m.decks_loading()}</p>
	{:else if data.items.length === 0}
		<p class="mt-6">{m.wishlist_empty()}</p>
	{:else}
		<div class="mt-4 flex flex-wrap items-center gap-3">
			{#if data.triggeredCount > 0}
				<p class="font-medium" data-testid="wishlist-triggered">
					{data.triggeredCount === 1
						? m.wishlist_triggered_one()
						: m.wishlist_triggered({ count: data.triggeredCount })}
				</p>
			{/if}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() più la query -->
			<a class="{button} sm:ml-auto" href={`${resolve(localized('/buy'))}?wishlist=1`}
				>{m.wishlist_buy()}</a
			>
		</div>
		{#if data.items.length >= data.limit}
			<p class="mt-2 text-sm text-text-2">{m.wishlist_limit({ limit: data.limit })}</p>
		{/if}
		{#if form && 'invalid' in form}
			<p class="mt-3 text-sm text-danger" role="alert">{m.wishlist_invalid()}</p>
		{/if}

		<ul class="mt-4 divide-y divide-border border-y border-border">
			{#each data.items as item (item.id)}
				<li class="flex gap-3 py-3" data-testid="wishlist-row">
					{#if item.image}
						<img
							src={item.image}
							alt=""
							width="73"
							height="102"
							loading="lazy"
							class="h-[102px] w-[73px] shrink-0 rounded-[4.5%] bg-surface"
						/>
					{:else}
						<span class="h-[102px] w-[73px] shrink-0 rounded border border-border bg-surface"
						></span>
					{/if}
					<div class="min-w-0 flex-1">
						<p class="font-medium break-words">
							{#if item.href}
								<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() in localized -->
								<a class="hover:text-accent" href={resolve(localized(item.href))}>{item.name}</a>
							{:else}
								{item.name}
							{/if}
						</p>
						<p class="text-sm text-text-2">
							{#if item.anyPrinting}{m.wishlist_any()}{:else if item.printing}<span
									class="uppercase"
									>{item.printing.set} {item.printing.cn} · {item.printing.lang}</span
								>{/if}
							· {item.foil ? m.finish_foil() : m.finish_nonfoil()} · {thresholds(item)}
						</p>
						<p class="mt-1 flex flex-wrap items-center gap-x-3 text-sm tabular-nums">
							{#if item.gone}
								<span class="text-text-2">{m.wishlist_gone()}</span>
							{:else if item.ct !== null}
								<span>{m.wishlist_ct({ price: euro(item.ct) })}</span>
								{#if item.cmTrend !== null}
									<span class="flex items-center gap-1 text-text-2"
										>{m.wishlist_cm({ price: euro(item.cmTrend) })}<TrendBadge
											trend={item.trend}
										/></span
									>
								{/if}
							{:else if item.cmTrend !== null}
								<span class="flex items-center gap-1 text-text-2"
									>{m.wishlist_no_ct({ price: euro(item.cmTrend) })}<TrendBadge
										trend={item.trend}
									/></span
								>
							{:else}
								<span class="text-text-2">{m.wishlist_no_price()}</span>
							{/if}
						</p>
						{#if item.triggered && item.triggeredAt}
							<p class="mt-1 text-sm font-medium">
								{m.wishlist_hit({ date: dateFormat.format(new Date(item.triggeredAt)) })}
							</p>
						{/if}
						<div class="mt-2 flex flex-wrap items-start gap-2">
							<details>
								<summary
									class="{small} cursor-pointer list-none [&::-webkit-details-marker]:hidden"
									aria-label={m.wishlist_edit_label({ name: item.name })}
									>{m.wishlist_edit()}</summary
								>
								<form
									method="POST"
									action="?/save"
									use:enhance
									class="mt-2 flex flex-wrap items-end gap-2"
								>
									<input type="hidden" name="id" value={item.id} />
									<label class={label}>
										{m.wish_below()}
										<input
											class={input}
											name="below"
											inputmode="decimal"
											autocomplete="off"
											value={item.belowCents === null ? '' : decimal(item.belowCents)}
										/>
									</label>
									<label class={label}>
										{m.wish_drop()}
										<input
											class={input}
											name="drop"
											inputmode="numeric"
											autocomplete="off"
											value={item.dropPercent ?? ''}
										/>
									</label>
									<button class={small}>{m.wish_save()}</button>
								</form>
							</details>
							<form method="POST" action="?/remove" use:enhance>
								<input type="hidden" name="id" value={item.id} />
								<button class={small} aria-label={m.wishlist_remove_label({ name: item.name })}
									>{m.wish_remove()}</button
								>
							</form>
						</div>
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</article>
