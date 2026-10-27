<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import { browser } from '$app/env';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { Path } from '$app/types';
	import { parse } from '#lib/query/parser.ts';
	import * as m from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';
	import { accentFor } from '#lib/ui/accent.ts';
	import { useAccent } from '#lib/ui/accent-store.svelte.ts';
	import { enterOpensSelected, keyToAction, nextView, VIEWS, type View } from '#lib/ui/keyboard.ts';
	import ManaPips from '#lib/ui/ManaPips.svelte';
	import { cardPath, rowDomId, type ResultRow } from '#lib/ui/results.ts';
	import ResultsGrid from '#lib/ui/ResultsGrid.svelte';
	import ResultsSplit from '#lib/ui/ResultsSplit.svelte';
	import ResultsText from '#lib/ui/ResultsText.svelte';
	import SearchBar from '#lib/ui/SearchBar.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const STORAGE_KEY = 'grimorio.view';
	const viewLabels: Record<View, () => string> = {
		split: m.view_split,
		grid: m.view_grid,
		text: m.view_text
	};

	// La barra riparte dalla query dell'URL a ogni ricerca; mentre si scrive è libera.
	let q = $derived(data.q);
	// L'URL decide la vista; altrimenti `localStorage` (dopo il mount) e infine la vista divisa.
	let view = $derived<View>(data.view ?? 'split');
	let selectedId = $state('');
	let searchBox: HTMLDivElement | undefined = $state();

	const results = $derived(data.state === 'ok' ? data.results : []);
	const selected = $derived(results.find((r) => r.printingId === selectedId) ?? results[0]);

	// Accento dalla query dell'URL (non da ciò che si sta scrivendo); neutro se la query non è valida.
	function accentOfQuery() {
		const parsed = parse(data.q);
		return parsed.ok ? accentFor(parsed.ast) : 'neutral';
	}
	const accent = useAccent();
	// In SSR `$effect` non gira: l'accento va scritto subito, perché il layout lo legge dopo `children`.
	if (!browser) accent.key = accentOfQuery();
	$effect.pre(() => {
		accent.key = accentOfQuery();
	});
	$effect(() => () => {
		accent.key = 'neutral';
	});

	onMount(() => {
		if (data.view) return;
		try {
			const stored = localStorage.getItem(STORAGE_KEY);
			const found = VIEWS.find((v) => v === stored);
			if (found) view = found;
		} catch {
			// localStorage non disponibile (navigazione privata, dati bloccati): resta la vista divisa.
		}
	});

	/** Query string dell'URL corrente con le modifiche (`null` toglie il parametro). */
	const queryWith = (changes: Record<string, string | null>): string => {
		const params = new SvelteURLSearchParams(page.url.searchParams.toString());
		// La vista scelta (anche da `localStorage`) segue la navigazione; quella predefinita resta fuori dall'URL.
		if (data.view || view !== 'split') params.set('view', view);
		for (const [key, value] of Object.entries(changes)) {
			if (value === null) params.delete(key);
			else params.set(key, value);
		}
		const query = params.toString();
		return query ? `?${query}` : '';
	};
	/** Indirizzo localizzato di `/search` con i parametri correnti più le modifiche. */
	const searchHref = (changes: Record<string, string | null>) =>
		resolve(localizeHref(`/search${queryWith(changes)}`) as Path);

	const cardHref = (row: ResultRow) => resolve(localizeHref(cardPath(row)) as Path);
	const open = (row: ResultRow) => void goto(cardHref(row));
	const select = (row: ResultRow) => (selectedId = row.printingId);

	function submit(next: string) {
		void goto(searchHref({ q: next || null, page: null }), { reset: false });
	}

	function setView(next: View) {
		view = next;
		try {
			localStorage.setItem(STORAGE_KEY, next);
		} catch {
			// Niente `localStorage`: la scelta vale solo per questa pagina.
		}
		// Solo l'URL cambia (niente navigazione né nuovo `load`): la vista si può condividere.
		const url = new URL(page.url.href);
		url.searchParams.set('view', next);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- stesso indirizzo della pagina, cambia solo `view`
		void goto(url, { shallow: true, replace: true, state: page.state });
	}

	async function move(delta: 1 | -1) {
		if (results.length === 0) return;
		const index = results.indexOf(selected ?? results[0]);
		const next = results[Math.min(results.length - 1, Math.max(0, index + delta))];
		// In griglia e testo ogni scheda è un link: se il focus è nei risultati lo si porta sulla nuova
		// selezione, così selezione visibile, focus e Invio nativo puntano alla stessa carta.
		const moveFocus = view !== 'split' && !!document.activeElement?.closest('[data-results]');
		selectedId = next.printingId;
		await tick();
		const element = document.getElementById(rowDomId(next));
		if (moveFocus) {
			const link = element?.matches('a') ? element : element?.querySelector('a');
			link?.focus({ preventScroll: true });
		}
		element?.scrollIntoView({ block: 'nearest' });
	}

	function changePage(delta: 1 | -1) {
		if (data.state !== 'ok') return;
		if (delta === 1 ? !data.hasMore : data.page <= 1) return;
		const target = data.page + delta;
		void goto(searchHref({ page: target > 1 ? String(target) : null }));
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.defaultPrevented) return; // l'ha già gestito un componente (Esc nell'elenco dei suggerimenti)
		const target = event.target instanceof HTMLElement ? event.target : null;
		const targetIsInput =
			!!target && (target.matches('input, textarea, select') || target.isContentEditable);
		const action = keyToAction({
			key: event.key,
			targetIsInput,
			modifier: event.ctrlKey || event.metaKey || event.altKey
		});
		const hasResults = results.length > 0;
		switch (action.type) {
			case 'focusSearch':
				event.preventDefault();
				searchBox?.querySelector('input')?.focus();
				break;
			case 'escape':
				if (targetIsInput) target?.blur();
				break;
			case 'move':
				if (!hasResults) break;
				event.preventDefault();
				void move(action.delta);
				break;
			case 'open':
				// Invio su un link o un pulsante fa già il suo mestiere (tranne sui link dei risultati).
				if (
					!selected ||
					!enterOpensSelected({
						interactive: !!target?.closest('a, button'),
						resultLink: !!target?.closest('[data-result-link]')
					})
				)
					break;
				event.preventDefault();
				open(selected);
				break;
			case 'cycleView':
				if (hasResults) setView(nextView(view));
				break;
			case 'page':
				changePage(action.delta);
				break;
		}
	}
</script>

<svelte:window {onkeydown} />

<svelte:head>
	<title>{data.q ? m.results_title({ q: data.q }) : m.app_name()}</title>
</svelte:head>

<div class="space-y-3">
	<div bind:this={searchBox}>
		<SearchBar bind:value={q} autofocus={data.state === 'empty'} onsubmit={submit} />
	</div>
	<ManaPips value={q} onchange={(next) => ((q = next), submit(next))} />
</div>

{#if data.state === 'loading'}
	<section class="mt-8" role="status">
		<h1 class="text-xl font-semibold">{m.results_loading()}</h1>
		<p class="mt-1 text-text-2">{m.results_loading_hint()}</p>
	</section>
{:else if data.state === 'empty'}
	<section class="mt-8">
		<h1 class="text-xl font-semibold">{m.results_empty()}</h1>
		<p class="mt-1 text-text-2">{m.results_empty_hint()}</p>
	</section>
{:else if data.state === 'error'}
	<p role="alert" class="mt-6 text-[#ff8a80]">{m.results_error_hint()}</p>
{:else}
	<h1 class="sr-only">{m.results_list()}</h1>
	<div class="mt-5 flex flex-wrap items-center justify-between gap-3">
		<p class="text-sm text-text-2" aria-live="polite">
			{data.total === 1
				? m.results_count_one({ ms: data.tookMs })
				: m.results_count({ count: data.total, ms: data.tookMs })}
		</p>
		<div role="group" aria-label={m.view_label()} class="flex rounded-lg border border-border">
			{#each VIEWS as v (v)}
				<button
					type="button"
					aria-pressed={view === v}
					class="px-3 py-1 text-sm first:rounded-l-lg last:rounded-r-lg aria-pressed:bg-accent-ink aria-pressed:text-text"
					onclick={() => setView(v)}
				>
					{viewLabels[v]()}
				</button>
			{/each}
		</div>
	</div>

	{#if data.warnings.length > 0}
		<ul aria-label={m.results_warnings()} class="mt-3 space-y-1 text-sm text-[#e5c07b]">
			{#each data.warnings as warning, i (i)}
				<li><span class="font-semibold">{m.search_warning()}:</span> {warning.message}</li>
			{/each}
		</ul>
	{/if}

	{#if data.results.length === 0}
		<p class="mt-6 text-text-2">{m.results_none()}</p>
		{#if data.suggestions.length > 0}
			<p class="mt-3 text-sm">
				{m.results_did_you_mean()}
				{#each data.suggestions as name, i (name)}
					{#if i > 0},
					{/if}<a
						class="text-accent underline underline-offset-2"
						href={searchHref({ q: `!"${name.replace(/[\\"]/g, '\\$&')}"`, page: null })}>{name}</a
					>
				{/each}
			</p>
		{/if}
	{:else}
		<div class="mt-4" data-results>
			{#if view === 'grid'}
				<ResultsGrid
					results={data.results}
					selectedId={selected?.printingId ?? ''}
					href={cardHref}
					onselect={select}
				/>
			{:else if view === 'text'}
				<ResultsText
					results={data.results}
					selectedId={selected?.printingId ?? ''}
					href={cardHref}
					onselect={select}
				/>
			{:else}
				<ResultsSplit
					results={data.results}
					selectedId={selected?.printingId ?? ''}
					href={cardHref}
					onselect={select}
					onopen={open}
				/>
			{/if}
		</div>

		<nav aria-label={m.pagination_label()} class="mt-6 flex items-center justify-between text-sm">
			{#if data.page > 1}
				<a
					class="rounded-lg border border-border px-3 py-1.5 hover:border-accent"
					rel="prev"
					aria-label={m.page_prev()}
					href={searchHref({ page: data.page > 2 ? String(data.page - 1) : null })}>←</a
				>
			{:else}
				<span class="invisible px-3 py-1.5" aria-hidden="true">←</span>
			{/if}
			<span class="text-text-2">{m.page_current({ page: data.page })}</span>
			{#if data.hasMore}
				<a
					class="rounded-lg border border-border px-3 py-1.5 hover:border-accent"
					rel="next"
					aria-label={m.page_next()}
					href={searchHref({ page: String(data.page + 1) })}>→</a
				>
			{:else}
				<span class="invisible px-3 py-1.5" aria-hidden="true">→</span>
			{/if}
		</nav>
		<p class="mt-4 hidden text-xs text-text-2 min-[900px]:block">{m.results_keys_hint()}</p>
	{/if}
{/if}
