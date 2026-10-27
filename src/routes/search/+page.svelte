<script lang="ts">
	import { browser } from '$app/env';
	import { goto } from '$app/navigation';
	import { parse } from '#lib/query/parser.ts';
	import * as m from '#lib/paraglide/messages.js';
	import { accentFor } from '#lib/ui/accent.ts';
	import { useAccent } from '#lib/ui/accent-store.svelte.ts';
	import FilterPanel from '#lib/ui/FilterPanel.svelte';
	import ManaPips from '#lib/ui/ManaPips.svelte';
	import ResultsSection from '#lib/ui/ResultsSection.svelte';
	import SearchBar from '#lib/ui/SearchBar.svelte';
	import { siteImage } from '#lib/ui/seo.ts';
	import { siteOrigin } from '#lib/ui/site-origin.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// La barra riparte dalla query dell'URL a ogni ricerca; mentre si scrive è libera.
	let q = $derived(data.q);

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
		void goto(section.hrefWith({ q: next || null, page: null }), { reset: false });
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
	<div data-search>
		<SearchBar bind:value={q} autofocus={data.state === 'empty'} onsubmit={submit} />
	</div>
	<ManaPips value={q} onchange={(next) => ((q = next), submit(next))} />
	<FilterPanel value={q} onchange={(next) => ((q = next), submit(next))} />
</div>

<ResultsSection bind:this={section} {data} path="/search" />
