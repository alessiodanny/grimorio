<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import {
		addDays,
		importedNote,
		percentOf,
		priceTrendOf,
		sampleDaily,
		type Trend
	} from '#lib/prices/history.ts';
	import type { PriceHistory } from '#lib/server/pages/price-history.ts';
	import DailyChart from './DailyChart.svelte';

	/**
	 * Price history of a printing (spec fase 7 §5): Cardmarket trend and CardTrader minimum as step
	 * lines on one euro axis, with the 30-day trend, period and finish controls, a crosshair tooltip
	 * and the data as a table. Drawn as SVG on the server; the pointer and the controls need JS.
	 */
	let { history, lang, locale }: { history: PriceHistory; lang: string; locale: string } = $props();

	const RANGES = [30, 90, 365] as const;
	const RANGE_LABELS = {
		30: m.history_range_30,
		90: m.history_range_90,
		365: m.history_range_365
	};
	let range = $state<(typeof RANGES)[number]>(90);

	const hasFinish = (f: 'normal' | 'foil') =>
		history.cardmarket[f].length > 0 || history.cardtrader[f].length > 0;
	let chosenFinish = $state<'normal' | 'foil' | null>(null);
	const finish = $derived(chosenFinish ?? (hasFinish('normal') ? 'normal' : 'foil'));

	const longFormat = $derived(
		new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' })
	);
	const dateOf = (d: string) => new Date(`${d}T00:00:00Z`);

	const series = $derived(
		[
			{
				key: 'cardmarket',
				label: m.history_series_cardmarket(),
				color: 'var(--series-1)',
				steps: history.cardmarket[finish]
			},
			{
				key: 'cardtrader',
				label: m.history_series_cardtrader({ lang: lang.toUpperCase() }),
				color: 'var(--series-2)',
				steps: history.cardtrader[finish]
			}
		].filter((s) => s.steps.length > 0)
	);

	// the window: the chosen period, or less when the history is shorter
	const to = $derived(history.to);
	const from = $derived.by(() => {
		if (!to || !history.from) return null;
		const start = addDays(to, -(range - 1));
		return history.from > start ? history.from : start;
	});
	// the Cardmarket days before our own history come from MTGJSON (fase 10 §3)
	const imported = $derived(importedNote(history.cardmarket[finish], from));
	const days = $derived.by(() => {
		if (!from || !to) return [] as string[];
		const out: string[] = [];
		for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
		return out;
	});
	const values = $derived(series.map((s) => (from && to ? sampleDaily(s.steps, from, to) : [])));

	// the trend: Cardmarket, else CardTrader (§4)
	const trend = $derived.by((): { trend: Trend; source: string } | null => {
		if (!to) return null;
		const t = priceTrendOf(history.cardmarket[finish], history.cardtrader[finish], to);
		if (!t) return null;
		const source =
			t.source === 'cardmarket' ? m.history_source_cardmarket() : m.history_source_cardtrader();
		return { trend: t, source };
	});
	const TREND_TEXT = {
		up: m.history_trend_up,
		down: m.history_trend_down,
		flat: m.history_trend_flat
	};
	const ARROWS = { up: '↗', down: '↘', flat: '→' };
	const percent = (change: number) =>
		`${change > 0 ? '+' : change < 0 ? '−' : ''}${percentOf(change)}%`;

	// table: the days a price changed, in the window
	const changes = $derived.by(() => {
		if (!from || !to) return [];
		const dates = [from, ...series.flatMap((s) => s.steps.map((st) => st.date))].filter(
			(d) => d >= from && d <= to
		);
		return [...new Set(dates)].sort().reverse();
	});

	const tab =
		'rounded px-2 py-1 text-sm aria-pressed:bg-surface aria-pressed:text-text text-text-2';
</script>

<div class="price-chart">
	{#if !to || series.length === 0}
		<p class="text-sm text-text-2">{m.history_none()}</p>
	{:else}
		<p class="text-sm" data-testid="price-trend">
			{#if trend}
				<span aria-hidden="true">{ARROWS[trend.trend.direction]}</span>
				<span class="font-medium">{TREND_TEXT[trend.trend.direction]()}</span>
				<span class="text-text-2"
					>· {m.history_trend_detail({
						change: percent(trend.trend.change),
						days: trend.trend.days,
						source: trend.source
					})}</span
				>
			{:else}
				<span class="text-text-2">{m.history_no_trend()}</span>
			{/if}
		</p>

		<div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
			<div class="flex gap-1" role="group" aria-label={m.history_range_label()}>
				{#each RANGES as r (r)}
					<button type="button" class={tab} aria-pressed={range === r} onclick={() => (range = r)}
						>{RANGE_LABELS[r]()}</button
					>
				{/each}
			</div>
			{#if hasFinish('normal') && hasFinish('foil')}
				<div class="flex gap-1" role="group" aria-label={m.history_finish_label()}>
					<button
						type="button"
						class={tab}
						aria-pressed={finish === 'normal'}
						onclick={() => (chosenFinish = 'normal')}>{m.history_finish_normal()}</button
					>
					<button
						type="button"
						class={tab}
						aria-pressed={finish === 'foil'}
						onclick={() => (chosenFinish = 'foil')}>{m.history_finish_foil()}</button
					>
				</div>
			{/if}
		</div>

		<DailyChart
			{days}
			series={series.map((s, k) => ({
				key: s.key,
				label: s.label,
				color: s.color,
				values: values[k]
			}))}
			label={m.history_chart_label({
				from: longFormat.format(dateOf(days[0])),
				to: longFormat.format(dateOf(to))
			})}
			{locale}
			tableDays={changes}
		>
			{#snippet notes()}
				{#if history.from && history.from > addDays(to, -(range - 1))}
					<p class="mt-2 text-xs text-text-2">
						{m.history_since({ date: longFormat.format(dateOf(history.from)) })}
					</p>
				{/if}
				{#if imported}
					<p class="mt-2 text-xs text-text-2">
						{m.history_mtgjson({ date: longFormat.format(dateOf(imported)) })}
					</p>
				{/if}
			{/snippet}
		</DailyChart>
	{/if}
</div>
