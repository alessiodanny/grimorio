<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import type { PrintingPrices } from '#lib/server/pages/card.ts';

	/** Prezzi Cardmarket e CardTrader della stampa (spec fase 2 §7.1); `lang` è la sua lingua. */
	let { prices, lang, locale }: { prices: PrintingPrices; lang: string; locale: 'it' | 'en' } =
		$props();

	const euro = (value: number | null) =>
		value === null
			? '–'
			: new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(value);
	const date = (iso: string) =>
		new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
			new Date(`${iso}T00:00:00Z`)
		);

	const cm = $derived(prices.cardmarket);
	const ct = $derived(prices.cardtrader);
	const cell = 'px-3 py-2 align-top tabular-nums';
</script>

<div class="overflow-x-auto rounded-lg border border-border">
	<table class="w-full min-w-[30rem] text-left text-sm">
		<thead class="bg-surface text-xs text-text-2 uppercase">
			<tr>
				<th scope="col" class="px-3 py-2">{m.prices_source()}</th>
				<th scope="col" class="px-3 py-2">{m.prices_plain()}</th>
				<th scope="col" class="px-3 py-2">{m.prices_foil()}</th>
			</tr>
		</thead>
		<tbody>
			<tr class="border-t border-border">
				<th scope="row" class="px-3 py-2 align-top font-medium">Cardmarket</th>
				{#if cm}
					{#each [[cm.low, cm.trend, cm.avg30], [cm.lowFoil, cm.trendFoil, cm.avg30Foil]] as [low, trend, avg30], i (i)}
						<td class={cell}>
							<span class="block">{m.prices_low()} {euro(low)}</span>
							<span class="block text-text-2">{m.prices_trend()} {euro(trend)}</span>
							<span class="block text-text-2">{m.prices_avg30()} {euro(avg30)}</span>
						</td>
					{/each}
				{:else}
					<td class="px-3 py-2 text-text-2" colspan="2">{m.prices_no_offers()}</td>
				{/if}
			</tr>
			<tr class="border-t border-border">
				<th scope="row" class="px-3 py-2 align-top font-medium">
					CardTrader <span class="text-text-2">({lang.toUpperCase()})</span>
				</th>
				{#if ct && (ct.lang.min !== null || ct.lang.minFoil !== null)}
					{#each [[ct.lang.min, ct.lang.minZero], [ct.lang.minFoil, ct.lang.minZeroFoil]] as [min, zero], i (i)}
						<td class={cell}>
							<span class="block">{m.prices_nm()} {euro(min)}</span>
							{#if zero !== null}
								<span class="block text-text-2">{m.prices_zero()} {euro(zero)}</span>
							{/if}
						</td>
					{/each}
				{:else}
					<td class="px-3 py-2 text-text-2" colspan="2">{m.prices_no_offers()}</td>
				{/if}
			</tr>
			<tr class="border-t border-border">
				<th scope="row" class="px-3 py-2 align-top font-medium">
					CardTrader <span class="text-text-2">({m.prices_any_lang()})</span>
				</th>
				{#if ct && (ct.anyLang.min !== null || ct.anyLang.minFoil !== null)}
					<td class={cell}>{m.prices_nm()} {euro(ct.anyLang.min)}</td>
					<td class={cell}>{m.prices_nm()} {euro(ct.anyLang.minFoil)}</td>
				{:else}
					<td class="px-3 py-2 text-text-2" colspan="2">{m.prices_no_offers()}</td>
				{/if}
			</tr>
		</tbody>
	</table>
</div>
{#if cm || ct}
	<p class="mt-2 text-xs text-text-2">
		{#if cm}{m.prices_updated({ source: 'Cardmarket', date: date(cm.date) })}{/if}
		{#if cm && ct}·{/if}
		{#if ct}{m.prices_updated({ source: 'CardTrader', date: date(ct.date) })}{/if}
	</p>
{/if}
