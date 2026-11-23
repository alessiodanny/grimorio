<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { BuyResult } from '#lib/server/buy/run.ts';
	import { localized, pathOf } from './localized.ts';

	/**
	 * The cart of the purchase optimizer (spec fase 5 §8): summary, comparisons, one parcel per seller with
	 * its copies, the cards not found and what to know about the data.
	 */
	let { result }: { result: BuyResult } = $props();

	const euroFormat = $derived(
		new Intl.NumberFormat(getLocale(), { style: 'currency', currency: 'EUR' })
	);
	const euro = (cents: number) => euroFormat.format(cents / 100);
	const regionNames = $derived(new Intl.DisplayNames([getLocale()], { type: 'region' }));
	const dateFormat = $derived(
		new Intl.DateTimeFormat(getLocale(), { dateStyle: 'long', timeStyle: 'short' })
	);
	const CONDITION = ['M', 'NM', 'SP', 'MP', 'PL', 'PO'];
	const best = $derived(result.best);
	/** fase 8: «Qualcosa non torna? Segnalalo», con il tipo «problema» e la pagina di partenza. */
	const reportHref = $derived(
		`${resolve(localized('/feedback'))}?kind=problem&from=${encodeURIComponent(pathOf(page.url))}`
	);
	const saving = $derived(result.naive.total - best.total);
</script>

<section class="mt-8" aria-live="polite">
	<h2 class="text-xl font-semibold">{m.buy_best_title()}</h2>
	{#if best.parcels === 0}
		<p class="mt-2 text-sm">{m.buy_none()}</p>
	{:else}
		<div class="mt-3 rounded-lg border border-accent p-4">
			<p class="text-3xl font-semibold tabular-nums" data-testid="buy-total">{euro(best.total)}</p>
			<p class="mt-1 text-sm text-text-2">
				{m.buy_best_summary({ cards: euro(best.cards), shipping: euro(best.shipping) })} ·
				{m.buy_parcels({ count: best.parcels })}
			</p>
			{#if saving > 0}
				<p class="mt-2 text-sm">{m.buy_saving({ amount: euro(saving) })}</p>
			{/if}
			{#if result.overBudget !== null}
				<p class="mt-2 text-sm font-medium" role="alert">
					{m.buy_over_budget({ amount: euro(result.overBudget) })}
				</p>
			{/if}
		</div>
	{/if}

	<h3 class="mt-6 text-lg font-semibold">{m.buy_compare_title()}</h3>
	<dl class="mt-2 divide-y divide-border rounded-lg border border-border text-sm">
		<div class="flex flex-wrap justify-between gap-x-4 px-3 py-2">
			<dt>{m.buy_compare_naive()}</dt>
			<dd class="tabular-nums">
				{euro(result.naive.total)} · {m.buy_parcels({ count: result.naive.parcels })}
			</dd>
		</div>
		{#if result.single}
			<div class="flex flex-wrap justify-between gap-x-4 px-3 py-2">
				<dt>{m.buy_compare_single({ seller: result.single.seller })}</dt>
				<dd class="tabular-nums">
					{euro(result.single.total)}
					{#if result.single.missing > 0}
						· {m.buy_compare_missing({ count: result.single.missing })}
					{/if}
				</dd>
			</div>
		{/if}
		{#if result.zero}
			<div class="px-3 py-2">
				<div class="flex flex-wrap justify-between gap-x-4">
					<dt>{m.buy_compare_zero()}</dt>
					<dd class="tabular-nums">
						{euro(result.zero.cards)}
						{#if result.zero.missing > 0}
							· {m.buy_compare_missing({ count: result.zero.missing })}
						{/if}
					</dd>
				</div>
				<p class="mt-1 text-xs text-text-2">{m.buy_compare_zero_note()}</p>
			</div>
		{/if}
		<div class="px-3 py-2">
			<div class="flex flex-wrap justify-between gap-x-4">
				<dt>{m.buy_compare_cardmarket()}</dt>
				<dd class="tabular-nums">
					{euro(result.cardmarket.cards)}
					{#if result.cardmarket.missing > 0}
						· {m.buy_compare_missing({ count: result.cardmarket.missing })}
					{/if}
				</dd>
			</div>
			<p class="mt-1 text-xs text-text-2">{m.buy_compare_cardmarket_note()}</p>
		</div>
	</dl>

	{#each best.parcelList as parcel (parcel.seller.username)}
		<section class="mt-6 rounded-lg border border-border" data-testid="buy-parcel">
			<header
				class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border px-3 py-2"
			>
				<h3 class="font-semibold">
					{parcel.seller.username}
					<span class="text-sm font-normal text-text-2"
						>· {regionNames.of(parcel.seller.country)}</span
					>
					{#if parcel.seller.pro}
						<span class="ml-1 rounded bg-surface px-1.5 text-xs">{m.buy_seller_pro()}</span>
					{/if}
					{#if parcel.seller.zero}
						<span class="ml-1 rounded bg-surface px-1.5 text-xs">{m.buy_seller_zero()}</span>
					{/if}
				</h3>
				<p class="text-sm tabular-nums">{euro(parcel.subtotal + parcel.cost)}</p>
			</header>
			<ul class="divide-y divide-border text-sm">
				{#each parcel.items as item, i (i)}
					<li class="flex items-baseline gap-3 px-3 py-2">
						<span class="w-8 shrink-0 tabular-nums">{item.copies}×</span>
						<span class="min-w-0 flex-1">
							<a
								href={item.href}
								class="font-medium hover:text-accent"
								rel="external noopener sponsored"
								target="_blank"
								title={m.buy_open()}>{item.name}</a
							>
							<span class="block text-xs text-text-2">
								{item.set.toUpperCase()} #{item.cn} · {item.lang.toUpperCase()} · {CONDITION[
									item.condition
								]}{item.foil ? ' · foil' : ''}{item.copies > 1
									? ` · ${m.buy_each({ price: euro(item.price) })}`
									: ''}
							</span>
						</span>
						<span class="shrink-0 tabular-nums">{euro(item.price * item.copies)}</span>
					</li>
				{/each}
			</ul>
			<footer
				class="flex flex-wrap justify-between gap-x-4 border-t border-border px-3 py-2 text-xs text-text-2"
			>
				<span>
					{parcel.method.name}{parcel.method.tracked ? ` · ${m.buy_shipping_tracked()}` : ''}
					{#if parcel.method.days}
						· {m.buy_shipping_days({ from: parcel.method.days[0], to: parcel.method.days[1] })}
					{/if}
				</span>
				<span class="tabular-nums">
					{parcel.cost === 0 ? m.buy_shipping_free() : euro(parcel.cost)}
				</span>
			</footer>
		</section>
	{/each}

	{#if best.unfilled.length}
		<h3 class="mt-6 text-lg font-semibold">{m.buy_unfilled_title()}</h3>
		<ul class="mt-1 list-disc pl-5 text-sm">
			{#each best.unfilled as u, i (i)}
				<li>{u.copies}× {u.name}</li>
			{/each}
		</ul>
	{/if}

	<h3 class="mt-6 text-lg font-semibold">{m.buy_notes_title()}</h3>
	<ul class="mt-1 list-disc pl-5 text-sm text-text-2">
		{#if result.offersDate}
			<li>{m.buy_note_date({ date: dateFormat.format(new Date(result.offersDate)) })}</li>
		{/if}
		<li>{m.buy_note_destination()}</li>
		<li>{m.buy_note_eu()}</li>
		{#if result.noShipping > 0}
			<li>{m.buy_note_no_shipping({ count: result.noShipping })}</li>
		{/if}
		<li>
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() in reportHref, più la query -->
			<a class="underline hover:text-accent" href={reportHref} rel="nofollow"
				>{m.feedback_report_link()}</a
			>
		</li>
	</ul>
</section>
