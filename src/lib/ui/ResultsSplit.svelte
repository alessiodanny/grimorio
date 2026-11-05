<script lang="ts">
	import { page } from '$app/state';
	import { MediaQuery } from 'svelte/reactivity';
	import * as m from '#lib/paraglide/messages.js';
	import AddToDeck from './AddToDeck.svelte';

	const owned = $derived(page.data.owned as Record<string, number> | null | undefined);
	import CardPreview from './CardPreview.svelte';
	import ManaCost from './ManaCost.svelte';
	import { powerToughness, rowDomId, shortType, type ResultRow } from './results.ts';
	import ResultPrice from './ResultPrice.svelte';

	let {
		results,
		selectedId,
		href,
		onselect,
		onopen
	}: {
		results: ResultRow[];
		selectedId: string;
		/** Indirizzo (già localizzato) della pagina della carta. */
		href: (row: ResultRow) => string;
		onselect: (row: ResultRow) => void;
		onopen: (row: ResultRow) => void;
	} = $props();

	// Da 900 px in su due colonne: il clic seleziona. Sotto, una colonna: toccare apre la carta.
	const wide = new MediaQuery('min-width: 900px');
	const selected = $derived(results.find((r) => r.printingId === selectedId) ?? results[0]);
</script>

<div class="grid gap-6 min-[900px]:grid-cols-[minmax(0,1fr)_21rem]">
	<!-- Il focus sta sulla lista (tabindex): la tastiera è gestita dalla pagina per tutta la finestra. -->
	<ul
		role="listbox"
		tabindex="0"
		aria-label={m.results_list()}
		aria-activedescendant={rowDomId(selected)}
		class="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface"
	>
		{#each results as row (row.printingId)}
			{@const pt = powerToughness(row)}
			<!-- Il clic è un'estensione del mouse: la tastiera passa dalla lista (j/k/Invio). -->
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<li
				id={rowDomId(row)}
				role="option"
				aria-selected={row === selected}
				class="flex cursor-pointer items-center gap-3 border-l-2 border-transparent px-3 py-1.5 text-sm aria-selected:border-accent aria-selected:bg-accent-ink"
				onclick={() => (wide.current ? onselect(row) : onopen(row))}
				ondblclick={() => onopen(row)}
			>
				<span class="min-w-0 flex-1 truncate font-medium" title={row.name}>{row.displayName}</span>
				<!-- sui telefoni il segno lascerebbe troppo poco al nome: resta il prezzo -->
				<ResultPrice
					cm={row.cm}
					trend={row.trend}
					class="shrink-0 text-xs text-text-2"
					trendClass="max-sm:hidden"
				/>
				{#if owned?.[row.oracleId]}
					<span
						class="shrink-0 rounded bg-accent-ink px-1.5 text-xs tabular-nums"
						title={m.collection_owned({ count: owned[row.oracleId] })}>×{owned[row.oracleId]}</span
					>
				{/if}
				<ManaCost cost={row.manaCost} />
				<span class="w-10 shrink-0 text-right text-text-2 tabular-nums">{pt}</span>
				<span class="hidden w-44 shrink-0 truncate text-text-2 sm:block" title={row.typeLine}>
					{shortType(row.typeLine)}
				</span>
				<span class="w-10 shrink-0 text-right text-xs text-text-2 uppercase">{row.set}</span>
			</li>
		{/each}
	</ul>

	<aside
		aria-live="polite"
		aria-label={m.preview_label()}
		class="hidden self-start min-[900px]:sticky min-[900px]:top-4 min-[900px]:block"
	>
		{#key selected.printingId}
			{#if page.data.user}
				<div class="mb-3 flex justify-end">
					<AddToDeck card={{ oracleId: selected.oracleId, name: selected.name }} />
				</div>
			{/if}
			<CardPreview row={selected} href={href(selected)} />
		{/key}
	</aside>
</div>
