<script lang="ts">
	import { page } from '$app/state';
	import AddToDeck from './AddToDeck.svelte';

	/** Copie possedute per carta (fase 4), solo con una sessione. */
	const owned = $derived(page.data.owned as Record<string, number> | null | undefined);
	import * as m from '#lib/paraglide/messages.js';
	import { rowDomId, smallImage, type ResultRow } from './results.ts';
	import ResultPrice from './ResultPrice.svelte';

	let {
		results,
		selectedId,
		href,
		onselect
	}: {
		results: ResultRow[];
		selectedId: string;
		href: (row: ResultRow) => string;
		onselect: (row: ResultRow) => void;
	} = $props();
</script>

<ul
	aria-label={m.results_list()}
	class="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
>
	{#each results as row (row.printingId)}
		{@const current = row.printingId === selectedId}
		<li class="relative">
			<!-- l'etichetta «Ne hai» sta sull'immagine, non sul prezzo sotto -->
			<div class="relative">
				<!-- eslint-disable svelte/no-navigation-without-resolve -- `href` arriva già risolto dalla pagina -->
				<a
					id={rowDomId(row)}
					data-result-link
					href={href(row)}
					aria-current={current ? 'true' : undefined}
					class="block rounded-[4.5%] outline-offset-4 aria-[current=true]:outline-2 aria-[current=true]:outline-accent"
					onfocus={() => onselect(row)}
				>
					<div class="aspect-[488/680] overflow-hidden rounded-[4.5%] bg-surface">
						{#if row.image}
							<img
								src={smallImage(row.image.normal)}
								alt={row.displayName}
								width="146"
								height="204"
								loading="lazy"
								class="size-full object-cover"
							/>
						{:else}
							<div class="flex size-full items-center justify-center p-2 text-center text-sm">
								{row.displayName}
							</div>
						{/if}
					</div>
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{#if owned?.[row.oracleId]}
					<span
						class="pointer-events-none absolute bottom-1.5 left-1.5 rounded bg-bg/85 px-1.5 text-xs font-semibold tabular-nums"
						title={m.collection_owned({ count: owned[row.oracleId] })}
						>{m.collection_owned({ count: owned[row.oracleId] })}</span
					>
				{/if}
			</div>
			<ResultPrice cm={row.cm} trend={row.trend} class="mt-1 text-xs text-text-2" />
			{#if page.data.user}
				<div class="absolute top-1.5 right-1.5">
					<AddToDeck card={{ oracleId: row.oracleId, name: row.name }} compact />
				</div>
			{/if}
		</li>
	{/each}
</ul>
