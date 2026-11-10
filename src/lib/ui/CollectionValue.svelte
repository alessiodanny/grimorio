<script lang="ts">
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import {
		changeLabel,
		VALUE_RANGES,
		type Mover,
		type ValueRange
	} from '#lib/collection/value-history.ts';
	import type { CollectionValueView } from '#lib/server/pages/collection-value.ts';
	import DailyChart from './DailyChart.svelte';
	import { localized } from './localized.ts';
	import { cardPath } from './results.ts';

	/**
	 * The value of the collection over time (spec fase 10 §5): today's value and the change of the
	 * market line in the chosen period, the two lines, how many cards they count, and the cards that
	 * moved the most in euros.
	 */
	let { value, locale }: { value: CollectionValueView; locale: string } = $props();

	let range = $state<ValueRange>(90);
	const period = $derived(value.periods[range]);
	const RANGE_LABELS = {
		30: m.history_range_30,
		90: m.history_range_90,
		365: m.history_range_365
	};

	const money = $derived(new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }));
	const euro = (cents: number) => money.format(cents / 100);
	const signed = (cents: number) => `${cents > 0 ? '▲ +' : '▼ −'}${euro(Math.abs(cents))}`;
	const FINISH = { nonfoil: m.finish_nonfoil, foil: m.finish_foil, etched: m.finish_etched };
	const longFormat = $derived(
		new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' })
	);
	const dateOf = (d: string) => new Date(`${d}T00:00:00Z`);

	// the change of the market line, with arrow and sign: never the colour alone
	const change = $derived(
		period.change === null
			? null
			: m.collection_value_change({
					change: changeLabel(period.change),
					days: period.days.length
				})
	);

	const series = $derived([
		{
			key: 'market',
			label: m.collection_value_market(),
			color: 'var(--series-1)',
			values: period.counted > 0 ? period.market : period.market.map(() => null)
		},
		{ key: 'real', label: m.collection_value_real(), color: 'var(--series-2)', values: period.real }
	]);
	// the table: the days either line changed, latest first
	const tableDays = $derived(
		period.days
			.filter(
				(_, i) =>
					i === 0 ||
					period.market[i] !== period.market[i - 1] ||
					period.real[i] !== period.real[i - 1]
			)
			.reverse()
	);

	const href = (mover: Mover) =>
		resolve(localized(cardPath({ set: mover.set, cn: mover.cn, lang: 'en' })));
	const tab =
		'rounded px-2 py-1 text-sm aria-pressed:bg-surface aria-pressed:text-text text-text-2';
</script>

{#snippet movers(title: string, list: Mover[], empty: string)}
	<div class="min-w-0 flex-1">
		<h3 class="text-sm font-semibold">{title}</h3>
		{#if list.length === 0}
			<p class="mt-1 text-sm text-text-2">{empty}</p>
		{:else}
			<ul class="mt-1 text-sm">
				{#each list as mover (mover.key)}
					<li class="flex items-baseline gap-2 py-0.5">
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() in href -->
						<a class="min-w-0 truncate hover:text-accent" href={href(mover)}>{mover.name}</a>
						<span class="shrink-0 text-xs text-text-2 uppercase">{mover.set} {mover.cn}</span>
						{#if mover.finish !== 'nonfoil'}
							<span class="shrink-0 text-xs">{FINISH[mover.finish]()}</span>
						{/if}
						<span class="ml-auto shrink-0 tabular-nums">{signed(mover.delta)}</span>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
{/snippet}

<section class="mt-6" aria-labelledby="value-heading">
	<h2 id="value-heading" class="text-lg font-semibold">{m.collection_value_heading()}</h2>
	<p class="mt-1 flex flex-wrap items-baseline gap-x-3">
		<span>{m.collection_value_today({ value: euro(value.today) })}</span>
		{#if change}<span class="text-text-2 tabular-nums" data-testid="value-change">{change}</span
			>{/if}
	</p>
	<div class="mt-3 flex gap-1" role="group" aria-label={m.history_range_label()}>
		{#each VALUE_RANGES as r (r)}
			<button type="button" class={tab} aria-pressed={range === r} onclick={() => (range = r)}
				>{RANGE_LABELS[r]()}</button
			>
		{/each}
	</div>
	<div class="mt-2">
		<DailyChart
			days={period.days}
			{series}
			label={m.collection_value_chart({
				from: longFormat.format(dateOf(period.from)),
				to: longFormat.format(dateOf(period.to))
			})}
			{locale}
			{tableDays}
		>
			{#snippet notes()}
				<p class="mt-2 text-xs text-text-2">
					{m.collection_value_coverage({ counted: period.counted, total: period.total })}
					{value.realSince
						? m.collection_value_real_since({ date: longFormat.format(dateOf(value.realSince)) })
						: m.collection_value_real_none()}
				</p>
			{/snippet}
		</DailyChart>
	</div>
	<div class="mt-4 flex flex-col gap-4 sm:flex-row">
		{@render movers(m.collection_value_up(), period.up, m.collection_value_none_up())}
		{@render movers(m.collection_value_down(), period.down, m.collection_value_none_down())}
	</div>
</section>
