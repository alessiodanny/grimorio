<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { localized } from '#lib/ui/localized.ts';
	import DeckCard from '#lib/ui/DeckCard.svelte';
	import FilterPanel from '#lib/ui/FilterPanel.svelte';
	import { goToSearch } from '#lib/ui/go-search.ts';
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

	const href = (path: string) => resolve(localized(path));
	const loginHref = $derived(`${href('/login')}?next=${encodeURIComponent(localized('/'))}`);
	const euro = $derived(new Intl.NumberFormat(getLocale(), { style: 'currency', currency: 'EUR' }));
	/** Cosa fa Tapped oltre alla ricerca: deck e collezione solo se l'accesso è attivo, le frasi solo con la chiave. */
	const features = $derived<Array<{ title: () => string; text: () => string; path?: string }>>([
		{ title: m.home_feature_prices_title, text: m.home_feature_prices_text },
		// fase 5: l'ottimizzatore d'acquisto funziona anche senza account
		{ title: m.home_feature_buy_title, text: m.home_feature_buy_text, path: '/buy' },
		...(data.nlEnabled ? [{ title: m.home_feature_nl_title, text: m.home_feature_nl_text }] : []),
		...(data.authEnabled
			? [
					{ title: m.home_feature_decks_title, text: m.home_feature_decks_text },
					{ title: m.home_feature_collection_title, text: m.home_feature_collection_text }
				]
			: [])
	]);

	const submit = (next: string) => void goToSearch(next);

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
		{#if data.shortcuts?.searches.length}
			<!-- fase 10 §9: the saved searches, under the bar -->
			<nav aria-labelledby="home-searches" class="text-sm" data-testid="home-searches">
				<h2 id="home-searches" class="inline text-text-2">{m.home_your_searches()}:</h2>
				<ul class="inline">
					{#each data.shortcuts.searches as s (s.id)}
						<li class="ml-2 inline">
							<!-- eslint-disable svelte/no-navigation-without-resolve -- resolve() più la query -->
							<a
								class="text-accent hover:underline"
								href={`${resolve(localized('/search'))}?q=${s.href.slice('/search?q='.length)}`}
								>{s.name}</a
							>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->{#if s.newCount > 0}<span
									class="ml-1 text-xs text-text-2"
									>({m.home_search_new({ count: s.newCount })})</span
								>{/if}
						</li>
					{/each}
				</ul>
			</nav>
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

	{#if data.shortcuts}
		<!-- Fase 4: chi è entrato trova subito i suoi deck e la collezione. -->
		<section aria-labelledby="home-mine" class="grid gap-6 md:grid-cols-2">
			<h2 id="home-mine" class="sr-only">{m.home_your_decks()}</h2>
			<div class="rounded-lg border border-border p-4">
				<h3 class="text-sm text-text-2 uppercase">{m.home_your_decks()}</h3>
				{#if data.shortcuts.decks.length}
					<ul class="mt-2 space-y-1">
						{#each data.shortcuts.decks as deck (deck.id)}
							<li>
								<a class="hover:text-accent" href={href(`/deck/${deck.id}/${deck.slug}`)}
									>{deck.name}</a
								>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="mt-2 text-sm text-text-2">{m.home_no_decks()}</p>
				{/if}
				<p class="mt-3 flex gap-4 text-sm">
					<a class="text-accent underline underline-offset-2" href={href('/decks')}
						>{m.home_all_decks()}</a
					>
					<a class="text-accent underline underline-offset-2" href={href('/decks/import')}
						>{m.decks_import()}</a
					>
				</p>
			</div>
			<div class="rounded-lg border border-border p-4">
				<h3 class="text-sm text-text-2 uppercase">{m.home_your_collection()}</h3>
				<p class="mt-2">
					{#if data.shortcuts.collection}
						{m.home_collection_summary({
							copies: data.shortcuts.collection.copies,
							value: euro.format(data.shortcuts.collection.cm)
						})}
					{:else}
						<span class="text-sm text-text-2">{m.home_collection_empty()}</span>
					{/if}
				</p>
				<p class="mt-3 flex gap-4 text-sm">
					<a class="text-accent underline underline-offset-2" href={href('/collection')}
						>{m.home_open()}</a
					>
					<a class="text-accent underline underline-offset-2" href={href('/collection/import')}
						>{m.collection_import()}</a
					>
				</p>
			</div>
		</section>
	{:else}
		<!-- Per chi arriva la prima volta: cosa fa Tapped oltre alla ricerca. -->
		<section aria-labelledby="home-features">
			<h2 id="home-features" class="mb-3 text-sm text-text-2 uppercase">
				{m.home_features_title()}
			</h2>
			<ul class="grid gap-3 sm:grid-cols-2">
				{#each features as feature (feature.title)}
					<li class="rounded-lg border border-border px-4 py-3">
						<h3 class="font-semibold">
							{#if feature.path}
								<a class="hover:text-accent" href={href(feature.path)}>{feature.title()}</a>
							{:else}
								{feature.title()}
							{/if}
						</h3>
						<p class="mt-1 text-sm text-text-2">{feature.text()}</p>
					</li>
				{/each}
			</ul>
			{#if data.authEnabled}
				<p class="mt-4 text-center">
					<!-- eslint-disable svelte/no-navigation-without-resolve -- resolve() in href(), più la query -->
					<a
						class="inline-block rounded border border-accent px-4 py-2 text-sm font-medium text-accent hover:bg-accent-ink"
						href={loginHref}>{m.home_signin_cta()}</a
					>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</p>
			{/if}
		</section>
	{/if}

	{#if data.community.length}
		<section aria-labelledby="home-community">
			<div class="mb-3 flex items-baseline justify-between gap-4">
				<h2 id="home-community" class="text-sm text-text-2 uppercase">{m.community_title()}</h2>
				<a class="text-sm text-accent hover:underline" href={resolve(localized('/community'))}
					>{m.home_community_all()} →</a
				>
			</div>
			<ul class="grid gap-4 sm:grid-cols-3">
				{#each data.community as deck (deck.id)}
					<li><DeckCard {deck} /></li>
				{/each}
			</ul>
		</section>
	{/if}
</div>
