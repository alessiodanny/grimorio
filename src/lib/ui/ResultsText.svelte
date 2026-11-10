<script lang="ts">
	import { page } from '$app/state';
	import AddToDeck from './AddToDeck.svelte';

	const owned = $derived(page.data.owned as Record<string, number> | null | undefined);
	import * as m from '#lib/paraglide/messages.js';
	import ManaCost from './ManaCost.svelte';
	import RulesText from './RulesText.svelte';
	import { powerToughness, rowDomId, type ResultRow } from './results.ts';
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

	/** Testo da mostrare: quello stampato nella lingua della stampa, altrimenti l'oracle. */
	function textOf(row: ResultRow): string {
		const printed = row.preview.printed?.text;
		if (printed) return printed;
		return row.preview.faces
			.map((f) => f.text)
			.filter(Boolean)
			.join('\n—\n');
	}
</script>

<ul
	aria-label={m.results_list()}
	class="divide-y divide-border rounded-xl border border-border bg-surface"
>
	{#each results as row (row.printingId)}
		{@const current = row.printingId === selectedId}
		{@const pt = powerToughness(row)}
		<li
			id={rowDomId(row)}
			aria-current={current ? 'true' : undefined}
			class="border-l-2 border-transparent px-4 py-3 first:rounded-t-xl last:rounded-b-xl aria-[current=true]:border-accent aria-[current=true]:bg-accent-ink"
		>
			<div class="flex flex-wrap items-baseline gap-x-3">
				<!-- eslint-disable svelte/no-navigation-without-resolve -- `href` arriva già risolto dalla pagina -->
				<a
					class="font-semibold hover:text-accent"
					data-result-link
					href={href(row)}
					onfocus={() => onselect(row)}
					title={row.name}>{row.displayName}</a
				>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
				<ResultPrice cm={row.cm} trend={row.trend} class="text-sm text-text-2" />
				<ManaCost cost={row.manaCost} />
				<span class="ml-auto text-xs text-text-2 uppercase">{row.set} {row.cn}</span>
				{#if owned?.[row.oracleId]}
					<span class="rounded bg-accent-ink px-1.5 text-xs tabular-nums"
						>{m.collection_owned({ count: owned[row.oracleId] })}</span
					>
				{/if}
				{#if page.data.user}
					<AddToDeck card={{ oracleId: row.oracleId, name: row.name }} compact />
				{/if}
			</div>
			<p class="text-sm text-text-2">
				{row.typeLine}{#if pt}<span class="ml-2 text-text">{pt}</span>{/if}
			</p>
			<RulesText text={textOf(row)} class="mt-1 text-sm leading-relaxed" />
		</li>
	{/each}
</ul>
