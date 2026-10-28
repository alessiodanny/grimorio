<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { missingList, type Missing } from '#lib/deck/missing.ts';
	import { shopLinks } from '#lib/shop-links.ts';

	/**
	 * "Mancano N carte, circa X €" (fase 4 §7.4), solo per il proprietario del deck: l'elenco con i link
	 * d'acquisto della fase 2 (ricerca per nome, affiliati se configurati) e l'export delle mancanti.
	 */
	let {
		missing,
		affiliate,
		filename
	}: {
		missing: Missing;
		affiliate: { cardmarket?: string; cardtrader?: string };
		filename: string;
	} = $props();

	const euro = $derived(new Intl.NumberFormat(getLocale(), { style: 'currency', currency: 'EUR' }));
	const locale = $derived(getLocale() as 'it' | 'en');

	function download() {
		const url = URL.createObjectURL(new Blob([missingList(missing)], { type: 'text/plain' }));
		const a = document.createElement('a');
		a.href = url;
		a.download = filename;
		a.click();
		URL.revokeObjectURL(url);
	}
</script>

<section class="rounded-lg border border-border p-4" aria-label={m.collection_title()}>
	{#if missing.copies === 0}
		<p class="text-sm">{m.missing_none()}</p>
	{:else}
		<details>
			<summary class="cursor-pointer font-semibold">
				{m.missing_title({ count: missing.copies, price: euro.format(missing.cm) })}
			</summary>
			<ul class="mt-3 flex flex-col gap-1 text-sm">
				{#each missing.rows as row (row.oracleId)}
					{@const links = shopLinks(
						{ cardmarketId: null, blueprintId: null, name: row.name },
						locale,
						affiliate
					)}
					<li class="flex flex-wrap items-center gap-x-3">
						<span class="w-6 text-right tabular-nums">{row.missing}</span>
						<span class="min-w-0 flex-1 truncate">{row.name}</span>
						<span class="text-xs text-text-2"
							>{m.missing_owned({ owned: row.owned, needed: row.needed })}</span
						>
						<span class="w-16 text-right text-xs text-text-2 tabular-nums"
							>{row.priceCm !== null ? euro.format(row.priceCm) : '–'}</span
						>
						<!-- eslint-disable svelte/no-navigation-without-resolve -- negozi esterni -->
						<a
							class="text-xs underline hover:text-accent"
							href={links.cardmarket}
							rel="noopener {links.sponsored.cardmarket ? 'sponsored' : ''}"
							target="_blank">Cardmarket</a
						>
						<a
							class="text-xs underline hover:text-accent"
							href={links.cardtrader}
							rel="noopener {links.sponsored.cardtrader ? 'sponsored' : ''}"
							target="_blank">CardTrader</a
						>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					</li>
				{/each}
			</ul>
			<p class="mt-2 text-xs text-text-2">{m.missing_basics()}</p>
			<button
				type="button"
				class="mt-3 rounded border border-border bg-surface px-3 py-1.5 text-sm hover:border-accent hover:text-accent"
				onclick={download}>{m.missing_export()}</button
			>
		</details>
	{/if}
</section>
