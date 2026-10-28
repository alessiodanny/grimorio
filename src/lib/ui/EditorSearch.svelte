<script lang="ts">
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { Board } from '#lib/deck/types.ts';
	import type { ResultItem } from '#lib/server/search/search.ts';
	import ManaCost from './ManaCost.svelte';
	import { loadMode, NlSearch, saveMode, type SearchMode } from './nl-search.svelte.ts';
	import SearchBar from './SearchBar.svelte';
	import SearchModeToggle from './SearchModeToggle.svelte';
	import { useToasts } from './toast.svelte.ts';
	import { onMount } from 'svelte';

	/**
	 * La ricerca dentro l'editor (fase 4 §6.2): stessa sintassi e, se c'è, linguaggio naturale. Ogni
	 * risultato ha "+" (mazzo) e un menu per gli altri riquadri. `identity`: in un formato con comandante,
	 * l'identità dei comandanti, per il filtro `id<=` con un clic.
	 */
	let {
		onadd,
		nlEnabled = false,
		identity = null
	}: {
		onadd: (card: { oracleId: string; name: string }, board: Board) => void;
		nlEnabled?: boolean;
		identity?: string | null;
	} = $props();

	type Result = Pick<
		ResultItem,
		'oracleId' | 'name' | 'displayName' | 'manaCost' | 'typeLine' | 'cm'
	>;

	const toasts = useToasts();
	let query = $state('');
	let mode: SearchMode = $state('syntax');
	let results: Result[] = $state([]);
	let page = $state(1);
	let hasMore = $state(false);
	let searched = $state(false);
	let error: string | null = $state(null);
	let loading = $state(false);
	let controller: AbortController | undefined;

	const nl = new NlSearch(toasts, (translated) => {
		query = translated;
		mode = 'syntax';
		void run(translated, 1);
	});

	onMount(() => {
		if (nlEnabled) mode = loadMode();
	});

	async function run(q: string, p: number) {
		controller?.abort();
		const current = (controller = new AbortController());
		loading = true;
		try {
			const res = await fetch(`${resolve('/api/search')}?q=${encodeURIComponent(q)}&page=${p}`, {
				signal: current.signal
			});
			const body = await res.json();
			if (!res.ok) {
				error = body?.error?.message ?? m.editor_error_generic();
				results = [];
				hasMore = false;
			} else {
				error = null;
				results = p === 1 ? body.results : [...results, ...body.results];
				hasMore = body.hasMore;
				page = p;
			}
			searched = true;
		} catch {
			// aborted by a newer search
		} finally {
			if (controller === current) loading = false;
		}
	}

	/** Solo la carta: senza stampa, il deck usa la più economica (la stampa dei risultati è solo quella mostrata). */
	const pick = (r: Result) => ({ oracleId: r.oracleId, name: r.name });

	function submit(q: string) {
		if (!q.trim()) return;
		if (mode === 'natural') void nl.submit(q);
		else void run(q, 1);
	}

	function identityFilter() {
		const filter = `id<=${identity ? identity.toLowerCase() : 'c'}`;
		query = query.includes(filter) ? query : `${query} ${filter}`.trim();
		submit(query);
	}

	const euro = $derived(new Intl.NumberFormat(getLocale(), { style: 'currency', currency: 'EUR' }));
	const OTHER_BOARDS: Array<{ board: Board; label: () => string }> = [
		{ board: 'commander', label: m.board_commander },
		{ board: 'side', label: m.board_side },
		{ board: 'maybe', label: m.board_maybe }
	];
</script>

<section aria-labelledby="editor-search-heading" class="flex flex-col gap-3">
	<h2 id="editor-search-heading" class="text-lg font-semibold">{m.editor_search_heading()}</h2>
	{#if nlEnabled}
		<SearchModeToggle
			{mode}
			onchange={(next) => {
				mode = next;
				saveMode(next);
			}}
		/>
	{/if}
	<div aria-label={m.editor_search_label()}>
		<SearchBar
			bind:value={query}
			natural={mode === 'natural'}
			busy={nl.pending}
			oncancel={() => nl.cancel()}
			onsubmit={submit}
		/>
	</div>
	{#if identity !== null}
		<button
			type="button"
			class="self-start rounded border border-border px-2 py-1 text-xs text-text-2 hover:border-accent hover:text-accent"
			onclick={identityFilter}>{m.editor_identity_filter()}</button
		>
	{/if}

	{#if error}
		<p role="alert" class="text-sm">{error}</p>
	{:else if searched && results.length === 0 && !loading}
		<p class="text-sm text-text-2">{m.editor_search_empty()}</p>
	{/if}

	<ul class="flex flex-col divide-y divide-border" aria-busy={loading}>
		{#each results as result (result.oracleId)}
			<li class="flex items-center gap-2 py-1.5 text-sm">
				<button
					type="button"
					class="flex size-7 shrink-0 items-center justify-center rounded border border-border text-base hover:border-accent hover:text-accent"
					aria-label={m.editor_add({ name: result.name })}
					onclick={() => onadd(pick(result), 'main')}>+</button
				>
				<span class="min-w-0 flex-1">
					<span class="block truncate">{result.displayName}</span>
					<span class="block truncate text-xs text-text-2">{result.typeLine}</span>
				</span>
				<ManaCost cost={result.manaCost} />
				<span class="w-14 shrink-0 text-right text-xs text-text-2 tabular-nums"
					>{result.cm != null ? euro.format(result.cm) : ''}</span
				>
				<select
					class="w-8 shrink-0 rounded border border-border bg-bg text-xs text-text-2"
					aria-label={m.editor_add_to()}
					value=""
					onchange={(event) => {
						const select = event.currentTarget;
						if (select.value) onadd(pick(result), select.value as Board);
						select.value = '';
					}}
				>
					<option value="" disabled>…</option>
					{#each OTHER_BOARDS as option (option.board)}
						<option value={option.board}>{option.label()}</option>
					{/each}
				</select>
			</li>
		{/each}
	</ul>
	{#if hasMore}
		<button
			type="button"
			class="self-start rounded border border-border px-3 py-1 text-sm hover:border-accent hover:text-accent"
			disabled={loading}
			onclick={() => run(query, page + 1)}>{m.editor_search_more()}</button
		>
	{/if}
</section>
