<script lang="ts">
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { PriceTrend } from '#lib/prices/history.ts';
	import TrendBadge from './TrendBadge.svelte';

	/** Cardmarket price of a result and its trend (fase 10 §4.2); nothing without a price. */
	let {
		cm,
		trend,
		class: className = '',
		trendClass = ''
	}: {
		cm: number | null;
		trend: PriceTrend | null;
		class?: string;
		trendClass?: string;
	} = $props();

	const euro = $derived(new Intl.NumberFormat(getLocale(), { style: 'currency', currency: 'EUR' }));
</script>

{#if cm !== null}
	<span class="whitespace-nowrap tabular-nums {className}" data-price
		>{euro.format(cm)} <TrendBadge {trend} class={trendClass} /></span
	>
{/if}
