<script lang="ts">
	import { resolve } from '$app/paths';
	import type { Path } from '$app/types';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale, localizeHref } from '#lib/paraglide/runtime.js';
	import ResultsSection from '#lib/ui/ResultsSection.svelte';
	import { pageMeta } from '#lib/ui/seo.ts';
	import SeoHead from '#lib/ui/SeoHead.svelte';
	import SetIcon from '#lib/ui/SetIcon.svelte';
	import { siteOrigin } from '#lib/ui/site-origin.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const locale = $derived(getLocale());
	const set = $derived(data.set);
	const path = $derived(`/sets/${encodeURIComponent(set.code)}`);
	// Ogni pagina dell'elenco ha il suo indirizzo canonico.
	const metaPath = $derived(data.results.page > 1 ? `${path}?page=${data.results.page}` : path);
	const meta = $derived(
		pageMeta(metaPath, locale, siteOrigin(), {
			title: m.set_title({ name: set.name, code: set.code.toUpperCase() }),
			description: m.set_description({
				name: set.name,
				code: set.code.toUpperCase(),
				count: set.cardCount
			})
		})
	);
	const released = $derived(
		set.releasedAt
			? new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
					new Date(`${set.releasedAt}T00:00:00Z`)
				)
			: null
	);
</script>

<SeoHead {meta} />

<header class="flex items-center gap-4">
	<SetIcon uri={set.iconSvgUri} name={set.name} class="size-12 shrink-0" />
	<div class="min-w-0">
		<h1 class="text-2xl font-semibold">{set.name}</h1>
		<p class="text-sm text-text-2">
			<span class="font-mono uppercase">{set.code}</span>
			{#if released}· {m.set_released_on({ date: released })}{/if}
			· {set.cardCount === 1
				? m.sets_card_count_one()
				: m.sets_card_count({ count: set.cardCount })}
		</p>
		<p class="mt-1 text-sm">
			<a
				class="text-accent underline underline-offset-2"
				href={resolve(localizeHref('/sets') as Path)}>{m.set_back()}</a
			>
		</p>
	</div>
</header>

<div class="mt-6">
	<ResultsSection data={data.results} {path} heading="h2" />
</div>
