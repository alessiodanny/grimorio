<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import type { PriceTrend } from '#lib/prices/history.ts';
	import { trendBadge } from './trend-badge.ts';

	/**
	 * The 30-day trend next to a price (fase 10 §4.1); nothing when stable or unknown. Size and colour
	 * come from the wrapper: the results print it 60 times, so the markup stays short.
	 */
	let { trend, class: className = '' }: { trend: PriceTrend | null; class?: string } = $props();

	const badge = $derived(trendBadge(trend));
	const label = $derived.by(() => {
		if (!badge || !trend) return '';
		const source =
			trend.source === 'cardmarket' ? m.history_source_cardmarket() : m.history_source_cardtrader();
		const detail = m.history_trend_detail({ change: badge.change, days: trend.days, source });
		const text = badge.direction === 'up' ? m.history_trend_up() : m.history_trend_down();
		return `${text}: ${detail}`;
	});
</script>

{#if badge}
	<span class="whitespace-nowrap {className}" title={label}
		><span aria-hidden="true">{badge.short}</span><span class="sr-only">{label}</span></span
	>
{/if}
