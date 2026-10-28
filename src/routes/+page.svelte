<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { Path } from '$app/types';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale, localizeHref } from '#lib/paraglide/runtime.js';
	import FilterPanel from '#lib/ui/FilterPanel.svelte';
	import ManaPips from '#lib/ui/ManaPips.svelte';
	import { cardPath } from '#lib/ui/results.ts';
	import SearchBar from '#lib/ui/SearchBar.svelte';
	import SearchModeToggle from '#lib/ui/SearchModeToggle.svelte';
	import { loadMode, NlSearch, saveMode, type SearchMode } from '#lib/ui/nl-search.svelte.ts';
	import { useToasts } from '#lib/ui/toast.svelte.ts';
	import { pageMeta } from '#lib/ui/seo.ts';
	import SeoHead from '#lib/ui/SeoHead.svelte';
	import { siteOrigin } from '#lib/ui/site-origin.ts';
	import { searchPath } from '#lib/ui/syntax.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let q = $state('');

	const meta = $derived(
		pageMeta('/', getLocale(), siteOrigin(), {
			title: m.home_title(),
			description: m.home_description()
		})
	);

	/** Le sei ricerche d'esempio: testo e query stanno nei messaggi. */
	const examples = [
		{ query: m.home_example_1_query, label: m.home_example_1_label },
		{ query: m.home_example_2_query, label: m.home_example_2_label },
		{ query: m.home_example_3_query, label: m.home_example_3_label },
		{ query: m.home_example_4_query, label: m.home_example_4_label },
		{ query: m.home_example_5_query, label: m.home_example_5_label },
		{ query: m.home_example_6_query, label: m.home_example_6_label }
	];

	const href = (path: string) => resolve(localizeHref(path) as Path);

	function submit(next: string) {
		void goto(href(next ? searchPath(next) : '/search'));
	}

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
</script>

<SeoHead {meta} />

<div class="mx-auto flex max-w-3xl flex-col gap-10 py-6 md:py-12">
	<header class="text-center">
		<h1 class="text-4xl font-semibold tracking-tight md:text-5xl">{m.home_title()}</h1>
		<p class="mt-3 text-text-2">{m.home_tagline()}</p>
	</header>

	<div class="space-y-3">
		{#if data.nlEnabled}
			<div class="flex justify-center">
				<SearchModeToggle {mode} onchange={setMode} />
			</div>
		{/if}
		<div>
			<SearchBar
				bind:value={q}
				autofocus
				{natural}
				busy={nl.pending}
				oncancel={() => nl.cancel()}
				onsubmit={natural ? (text) => void nl.submit(text) : submit}
			/>
		</div>
		{#if !natural}
			<div class="flex justify-center">
				<ManaPips value={q} onchange={(next) => (q = next)} />
			</div>
			<FilterPanel value={q} onchange={(next) => (q = next)} />
		{/if}
	</div>

	{#if data.loading}
		<section role="status" class="text-center">
			<h2 class="text-lg font-semibold">{m.results_loading()}</h2>
			<p class="mt-1 text-text-2">{m.results_loading_hint()}</p>
		</section>
	{/if}

	<div class="grid items-start gap-10 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
		{#if data.card}
			<section aria-labelledby="home-random" class="mx-auto w-full max-w-60">
				<h2 id="home-random" class="mb-3 text-sm text-text-2 uppercase">{m.home_random_title()}</h2>
				<a
					href={href(cardPath(data.card))}
					aria-label={m.home_random_open({ name: data.card.name })}
					class="block rounded-[4.5%] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
				>
					<img
						src={data.card.image.normal}
						alt={data.card.name}
						width="488"
						height="680"
						class="h-auto w-full rounded-[4.5%] bg-surface"
					/>
				</a>
			</section>
		{/if}

		<section aria-labelledby="home-examples" class={data.card ? '' : 'md:col-span-2'}>
			<h2 id="home-examples" class="mb-3 text-sm text-text-2 uppercase">
				{m.home_examples_title()}
			</h2>
			<ul class="space-y-2">
				{#each examples as { query, label } (query())}
					<li>
						<a
							href={href(searchPath(query()))}
							class="block rounded-lg border border-border px-4 py-3 hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
						>
							<code class="font-mono text-base">{query()}</code>
							<span class="mt-0.5 block text-sm text-text-2">{label()}</span>
						</a>
					</li>
				{/each}
			</ul>
			<p class="mt-4 text-sm">
				<a class="text-accent underline underline-offset-2" href={href('/syntax')}
					>{m.home_examples_syntax()}</a
				>
			</p>
		</section>
	</div>
</div>
