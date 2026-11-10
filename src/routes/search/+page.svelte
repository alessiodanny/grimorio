<script lang="ts">
	import { onMount } from 'svelte';
	import { browser } from '$app/env';
	import { goto } from '$app/navigation';
	import { parse } from '#lib/query/parser.ts';
	import * as m from '#lib/paraglide/messages.js';
	import { accentFor } from '#lib/ui/accent.ts';
	import { useAccent } from '#lib/ui/accent-store.svelte.ts';
	import FilterPanel from '#lib/ui/FilterPanel.svelte';
	import ManaPips from '#lib/ui/ManaPips.svelte';
	import ResultsSection from '#lib/ui/ResultsSection.svelte';
	import SaveSearch from '#lib/ui/SaveSearch.svelte';
	import { page } from '$app/state';
	import SearchBar from '#lib/ui/SearchBar.svelte';
	import NlBannerBox from '#lib/ui/NlBanner.svelte';
	import SearchModeToggle from '#lib/ui/SearchModeToggle.svelte';
	import { loadMode, NlSearch, saveMode, type SearchMode } from '#lib/ui/nl-search.svelte.ts';
	import { useToasts } from '#lib/ui/toast.svelte.ts';
	import { siteImage } from '#lib/ui/seo.ts';
	import { siteOrigin } from '#lib/ui/site-origin.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// La barra riparte dalla query dell'URL a ogni ricerca; mentre si scrive è libera.
	let q = $derived(data.q);

	// Ricerca in linguaggio naturale (fase 3): la modalità si legge dal browser dopo l'idratazione.
	let mode = $state<SearchMode>('syntax');
	onMount(() => (mode = loadMode()));
	const natural = $derived(data.nlEnabled && mode === 'natural');
	const nl = new NlSearch(useToasts());
	function setMode(next: SearchMode) {
		mode = next;
		saveMode(next);
		nl.cancel();
	}
	// dopo una traduzione, in modalità naturale la barra mostra la frase e non la query
	$effect.pre(() => {
		if (natural && data.ai) q = data.ai;
	});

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

	let section: ResultsSection | undefined = $state();

	function submit(next: string) {
		if (!section) return;
		// una nuova ricerca con la sintassi non viene più dalla frase: via `ai` (e il riquadro)
		void goto(section.hrefWith({ q: next || null, page: null, ai: null }), { reset: false });
	}
</script>

<svelte:head>
	<title>{data.q ? m.results_title({ q: data.q }) : m.app_name()}</title>
	<!-- Le ricerche non vanno indicizzate, ma un link condiviso deve avere titolo e immagine. -->
	<meta property="og:site_name" content={m.app_name()} />
	<meta property="og:title" content={data.q ? m.results_title({ q: data.q }) : m.app_name()} />
	<meta property="og:image" content={siteImage(siteOrigin())} />
</svelte:head>

<div class="space-y-3">
	{#if data.nlEnabled}
		<div class="flex justify-end">
			<SearchModeToggle {mode} onchange={setMode} />
		</div>
	{/if}
	<div data-search>
		<SearchBar
			bind:value={q}
			autofocus={data.state === 'empty'}
			{natural}
			busy={nl.pending}
			oncancel={() => nl.cancel()}
			onsubmit={natural ? (text) => void nl.submit(text) : submit}
		/>
	</div>
	{#if data.banner}
		<NlBannerBox
			banner={data.banner}
			onedit={() => {
				setMode('syntax');
				q = data.q;
				document.querySelector<HTMLInputElement>('[data-search] input')?.focus();
			}}
		/>
	{/if}
	{#if !natural}
		<ManaPips value={q} onchange={(next) => ((q = next), submit(next))} />
		<FilterPanel value={q} onchange={(next) => ((q = next), submit(next))} />
	{/if}
	{#if page.data.user && data.state === 'ok'}
		<!-- fase 10 §9: the syntax of the page, never the natural-language sentence -->
		<SaveSearch q={data.q} result={form} />
	{/if}
</div>

<ResultsSection bind:this={section} {data} path="/search" />
