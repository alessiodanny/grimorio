<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';

	/**
	 * Page views per day as columns (spec fase 11 §4): one series, so no legend; the value of a day on
	 * hover and on focus, and every day in the table below.
	 */
	let {
		days,
		values,
		label,
		locale
	}: { days: string[]; values: number[]; label: string; locale: string } = $props();

	const dayFormat = $derived(
		new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' })
	);
	const longFormat = $derived(
		new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' })
	);
	const number = $derived(new Intl.NumberFormat(locale));
	const dateOf = (d: string) => new Date(`${d}T00:00:00Z`);

	let width = $state(640);
	const HEIGHT = 200;
	const M = { top: 12, right: 8, bottom: 28, left: 40 };
	const plotW = $derived(Math.max(120, width - M.left - M.right));
	const plotH = HEIGHT - M.top - M.bottom;
	const band = $derived(plotW / Math.max(1, days.length));
	const barW = $derived(Math.max(2, Math.min(24, band - 2)));

	/** Clean integer ticks from 0. */
	const scale = $derived.by(() => {
		const top = Math.max(1, ...values);
		const raw = top / 4;
		const mag = 10 ** Math.floor(Math.log10(raw));
		const step = Math.max(
			1,
			[1, 2, 5, 10].map((f) => f * mag).find((s) => s >= raw)!
		);
		const max = Math.ceil(top / step) * step;
		const ticks: number[] = [];
		for (let t = 0; t <= max; t += step) ticks.push(t);
		return { max, ticks };
	});
	const y = (v: number) => M.top + plotH - (v / scale.max) * plotH;
	const xMid = (i: number) => M.left + band * i + band / 2;
	/** A column grown from the baseline, square there and with a 4 px rounded top. */
	function barPath(i: number, v: number): string {
		const left = xMid(i) - barW / 2;
		const top = y(v);
		const r = Math.min(4, barW / 2, y(0) - top);
		return [
			`M${left},${y(0)}`,
			`V${top + r}`,
			`Q${left},${top} ${left + r},${top}`,
			`H${left + barW - r}`,
			`Q${left + barW},${top} ${left + barW},${top + r}`,
			`V${y(0)}`,
			'Z'
		].join(' ');
	}
	const labelEvery = $derived(Math.ceil(days.length / 6));

	let hover = $state<number | null>(null);
</script>

<div class="relative" bind:clientWidth={width}>
	<svg viewBox="0 0 {width} {HEIGHT}" width="100%" height={HEIGHT} role="img" aria-label={label}>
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
				x={M.left - 6}
				y={y(t)}
				dy="0.32em"
				text-anchor="end"
				class="fill-text-2 text-[11px] tabular-nums">{number.format(t)}</text
			>
		{/each}
		{#each values as v, i (days[i])}
			{#if v > 0}
				<path
					d={barPath(i, v)}
					fill="var(--series-1)"
					opacity={hover === null || hover === i ? 1 : 0.55}
				/>
			{/if}
			{#if i % labelEvery === 0 || i === days.length - 1}
				<text x={xMid(i)} y={HEIGHT - 8} text-anchor="middle" class="fill-text-2 text-[11px]"
					>{dayFormat.format(dateOf(days[i]))}</text
				>
			{/if}
		{/each}
	</svg>
	<!-- one hit area per day, the whole column high: easier to reach than the bar -->
	<div class="absolute flex" style:left="{M.left}px" style:top="{M.top}px" style:width="{plotW}px">
		{#each values as v, i (days[i])}
			<button
				type="button"
				class="shrink-0 outline-none focus-visible:ring-2 focus-visible:ring-accent"
				style:width="{band}px"
				style:height="{plotH}px"
				aria-label="{longFormat.format(dateOf(days[i]))}: {number.format(v)}"
				onpointerenter={() => (hover = i)}
				onpointerleave={() => (hover = null)}
				onfocus={() => (hover = i)}
				onblur={() => (hover = null)}
			></button>
		{/each}
	</div>
	{#if hover !== null}
		<div
			class="pointer-events-none absolute top-0 z-10 rounded border border-border bg-surface px-3 py-2 text-xs whitespace-nowrap shadow-lg"
			style:left={xMid(hover) < width / 2 ? `${xMid(hover) + 12}px` : null}
			style:right={xMid(hover) < width / 2 ? null : `${width - xMid(hover) + 12}px`}
			aria-hidden="true"
		>
			<p class="font-semibold tabular-nums">{number.format(values[hover])}</p>
			<p class="text-text-2">{longFormat.format(dateOf(days[hover]))}</p>
		</div>
	{/if}
</div>

<details class="mt-3 text-sm">
	<summary class="cursor-pointer text-text-2 hover:text-accent">{m.history_table()}</summary>
	<table class="mt-2 w-full text-left text-xs tabular-nums">
		<tbody>
			{#each [...days].reverse() as day, k (day)}
				<tr class="border-t border-border">
					<td class="py-1 pr-3">{longFormat.format(dateOf(day))}</td>
					<td class="py-1 text-right">{number.format(values[days.length - 1 - k])}</td>
				</tr>
			{/each}
		</tbody>
	</table>
</details>

<style>
	/* Reference palette of the data-viz guide, dark step (as the price chart). */
	div {
		--series-1: #3987e5;
	}
</style>
