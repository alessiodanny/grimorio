<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import {
		addDays,
		importedNote,
		sampleDaily,
		trendOf,
		valueAt,
		type Step,
		type Trend
	} from '#lib/prices/history.ts';
	import type { PriceHistory } from '#lib/server/pages/price-history.ts';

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

	const money = $derived(new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }));
	const euro = (cents: number) => money.format(cents / 100);
	const dayFormat = $derived(
		new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' })
	);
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
		for (const [steps, source] of [
			[history.cardmarket[finish], m.history_source_cardmarket()],
			[history.cardtrader[finish], m.history_source_cardtrader()]
		] as Array<[Step[], string]>) {
			const t = trendOf(steps, to);
			if (t) return { trend: t, source };
		}
		return null;
	});
	const TREND_TEXT = {
		up: m.history_trend_up,
		down: m.history_trend_down,
		flat: m.history_trend_flat
	};
	const ARROWS = { up: '↗', down: '↘', flat: '→' };
	const percent = (change: number) =>
		`${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(Math.round(change * 100))}%`;

	// geometry
	let width = $state(640);
	const HEIGHT = 220;
	const M = { top: 12, right: 76, bottom: 28, left: 52 };
	const plotW = $derived(Math.max(120, width - M.left - M.right));
	const plotH = HEIGHT - M.top - M.bottom;
	const known = $derived(values.flat().filter((v): v is number => v !== null));
	const scale = $derived.by(() => {
		if (!known.length) return { min: 0, max: 100, ticks: [0, 50, 100] };
		let lo = Math.min(...known);
		let hi = Math.max(...known);
		if (lo === hi) {
			lo = Math.max(0, lo - Math.max(10, lo * 0.1));
			hi = hi + Math.max(10, hi * 0.1);
		}
		const raw = (hi - lo) / 3;
		const mag = 10 ** Math.floor(Math.log10(raw));
		const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw)!;
		const min = Math.max(0, Math.floor(lo / step) * step);
		const max = Math.ceil(hi / step) * step;
		const ticks: number[] = [];
		for (let t = min; t <= max + step / 2; t += step) ticks.push(Math.round(t));
		return { min, max, ticks };
	});
	const x = (i: number) => M.left + (days.length > 1 ? (i / (days.length - 1)) * plotW : plotW / 2);
	const y = (v: number) => M.top + plotH - ((v - scale.min) / (scale.max - scale.min || 1)) * plotH;

	/** A step line: the value holds until the next day with a different one; null lifts the pen. */
	function path(vals: Array<number | null>): string {
		let d = '';
		let prev: number | null = null;
		vals.forEach((v, i) => {
			if (v === null) {
				if (prev !== null) d += ` H${x(i).toFixed(1)}`;
			} else if (prev === null) d += ` M${x(i).toFixed(1)},${y(v).toFixed(1)}`;
			else if (v !== prev) d += ` H${x(i).toFixed(1)} V${y(v).toFixed(1)}`;
			prev = v;
		});
		if (prev !== null && vals.length) d += ` H${x(vals.length - 1).toFixed(1)}`;
		return d.trim();
	}

	const xTicks = $derived.by(() => {
		if (days.length < 2) return days.map((d, i) => ({ i, d }));
		const count = Math.min(5, days.length);
		return Array.from({ length: count }, (_, k) => {
			const i = Math.round((k / (count - 1)) * (days.length - 1));
			return { i, d: days[i] };
		});
	});

	// end labels, only when they do not collide
	const ends = $derived(
		series.map((s, k) => {
			const v = values[k].at(-1) ?? null;
			return v === null ? null : { y: y(v), text: euro(v), color: s.color };
		})
	);
	const showEnds = $derived(
		ends.filter(Boolean).length < 2 || Math.abs(ends[0]!.y - ends[1]!.y) >= 14
	);

	// crosshair
	let hover = $state<number | null>(null);
	function pointAt(event: PointerEvent) {
		const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
		const px = event.clientX - box.left;
		const i = Math.round(((px - M.left) / plotW) * (days.length - 1));
		hover = Math.max(0, Math.min(days.length - 1, i));
	}
	function onKey(event: KeyboardEvent) {
		if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
		event.preventDefault();
		const current = hover ?? days.length - 1;
		hover = Math.max(0, Math.min(days.length - 1, current + (event.key === 'ArrowLeft' ? -1 : 1)));
	}

	const current = $derived(hover ?? days.length - 1);
	/** The day and every series' value, for the tooltip's screen-reader twin. */
	const readout = (i: number) =>
		[
			days[i] ? longFormat.format(dateOf(days[i])) : '',
			...series.map((s, k) => {
				const v = values[k][i];
				return `${s.label}: ${v == null ? '–' : euro(v)}`;
			})
		].join(', ');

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

		<ul class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-2">
			{#each series as s (s.key)}
				<li class="flex items-center gap-1.5">
					<svg width="14" height="4" aria-hidden="true"
						><line x1="0" y1="2" x2="14" y2="2" stroke={s.color} stroke-width="2" /></svg
					>
					{s.label}
				</li>
			{/each}
		</ul>

		<!-- the pointer and the arrow keys move the crosshair; the table below has the same data -->
		<div
			class="relative mt-2 touch-pan-y rounded outline-none focus-visible:ring-2 focus-visible:ring-accent"
			bind:clientWidth={width}
			role="slider"
			aria-valuemin={0}
			aria-valuemax={days.length - 1}
			aria-valuenow={current}
			aria-valuetext={readout(current)}
			aria-label={m.history_chart_label({
				from: longFormat.format(dateOf(days[0])),
				to: longFormat.format(dateOf(to))
			})}
			tabindex="0"
			onpointermove={pointAt}
			onpointerdown={pointAt}
			onpointerleave={() => (hover = null)}
			onkeydown={onKey}
			onfocus={() => (hover ??= days.length - 1)}
			onblur={() => (hover = null)}
		>
			<svg
				viewBox="0 0 {width} {HEIGHT}"
				width="100%"
				height={HEIGHT}
				aria-hidden="true"
				class="block"
			>
				{#each scale.ticks as t (t)}
					<line
						x1={M.left}
						x2={M.left + plotW}
						y1={y(t)}
						y2={y(t)}
						stroke="var(--border)"
						stroke-width="1"
					/>
					<text
						x={M.left - 8}
						y={y(t)}
						dy="0.32em"
						text-anchor="end"
						class="fill-text-2 text-[11px] tabular-nums">{euro(t)}</text
					>
				{/each}
				{#each xTicks as tick (tick.i)}
					<text
						x={x(tick.i)}
						y={HEIGHT - 8}
						text-anchor={tick.i === 0 ? 'start' : tick.i === days.length - 1 ? 'end' : 'middle'}
						class="fill-text-2 text-[11px]">{dayFormat.format(dateOf(tick.d))}</text
					>
				{/each}
				{#each series as s, k (s.key)}
					<path
						d={path(values[k])}
						fill="none"
						stroke={s.color}
						stroke-width="2"
						stroke-linejoin="round"
						stroke-linecap="round"
					/>
					<!-- a value alone between gaps is a dot, or the line would have no length -->
					{#each values[k] as v, i (i)}
						{#if v !== null && values[k][i - 1] == null && values[k][i + 1] == null}
							<circle cx={x(i)} cy={y(v)} r="3" fill={s.color} />
						{/if}
					{/each}
				{/each}
				{#if showEnds}
					{#each ends as end, k (k)}
						{#if end}
							<text
								x={M.left + plotW + 8}
								y={end.y}
								dy="0.32em"
								class="fill-text text-[11px] font-medium tabular-nums">{end.text}</text
							>
						{/if}
					{/each}
				{/if}
				{#if hover !== null}
					<line
						x1={x(hover)}
						x2={x(hover)}
						y1={M.top}
						y2={M.top + plotH}
						stroke="var(--text-2)"
						stroke-width="1"
					/>
					{#each series as s, k (s.key)}
						{@const v = values[k][hover]}
						{#if v !== null}
							<circle
								cx={x(hover)}
								cy={y(v)}
								r="4"
								fill={s.color}
								stroke="var(--bg)"
								stroke-width="2"
							/>
						{/if}
					{/each}
				{/if}
			</svg>
			{#if hover !== null}
				<div
					class="pointer-events-none absolute top-0 z-10 rounded border border-border bg-surface px-3 py-2 text-xs whitespace-nowrap shadow-lg"
					style:left={x(hover) < width / 2 ? `${x(hover) + 12}px` : null}
					style:right={x(hover) < width / 2 ? null : `${width - x(hover) + 12}px`}
					aria-hidden="true"
				>
					<p class="text-text-2">{longFormat.format(dateOf(days[hover]))}</p>
					{#each series as s, k (s.key)}
						{@const v = values[k][hover]}
						<p class="mt-1 flex items-center gap-1.5">
							<svg width="12" height="4" aria-hidden="true"
								><line x1="0" y1="2" x2="12" y2="2" stroke={s.color} stroke-width="2" /></svg
							>
							<span class="font-semibold tabular-nums">{v === null ? '–' : euro(v)}</span>
							<span class="text-text-2">{s.label}</span>
						</p>
					{/each}
				</div>
			{/if}
		</div>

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

		<details class="mt-3 text-sm">
			<summary class="cursor-pointer text-text-2 hover:text-accent">{m.history_table()}</summary>
			<table class="mt-2 w-full text-left text-xs tabular-nums">
				<thead class="text-text-2">
					<tr>
						<th class="py-1 pr-3 font-normal">{m.history_date()}</th>
						{#each series as s (s.key)}
							<th class="py-1 pr-3 text-right font-normal">{s.label}</th>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#each changes as day (day)}
						<tr class="border-t border-border">
							<td class="py-1 pr-3">{longFormat.format(dateOf(day))}</td>
							{#each series as s (s.key)}
								{@const v = valueAt(s.steps, day)}
								<td class="py-1 pr-3 text-right">{v == null ? '–' : euro(v)}</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</details>
	{/if}
</div>

<style>
	/* Reference palette of the data-viz guide, steps for the dark surface (spec fase 7 §5). */
	.price-chart {
		--series-1: #3987e5;
		--series-2: #d95926;
	}
</style>
