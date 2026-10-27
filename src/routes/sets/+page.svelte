<script lang="ts">
	import { resolve } from '$app/paths';
	import type { Path } from '$app/types';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale, localizeHref } from '#lib/paraglide/runtime.js';
	import { pageMeta } from '#lib/ui/seo.ts';
	import SeoHead from '#lib/ui/SeoHead.svelte';
	import SetIcon from '#lib/ui/SetIcon.svelte';
	import { siteOrigin } from '#lib/ui/site-origin.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const meta = $derived(
		pageMeta('/sets', getLocale(), siteOrigin(), {
			title: m.sets_title(),
			description: m.sets_description()
		})
	);
	const setHref = (code: string) =>
		resolve(localizeHref(`/sets/${encodeURIComponent(code)}`) as Path);
</script>

<SeoHead {meta} />

<h1 class="text-2xl font-semibold">{m.sets_heading()}</h1>
<p class="mt-1 text-text-2">{m.sets_description()}</p>

<nav aria-label={m.sets_heading()} class="mt-4 flex flex-wrap gap-x-3 gap-y-1 text-sm">
	{#each data.years as { year } (year)}
		<a class="text-text-2 hover:text-accent" href={`#y${year}`}>{year || m.sets_year_unknown()}</a>
	{/each}
</nav>

{#each data.years as { year, sets } (year)}
	<section class="mt-8" aria-labelledby={`y${year}`}>
		<h2 id={`y${year}`} class="mb-3 scroll-mt-4 border-b border-border pb-1 text-xl font-semibold">
			{year || m.sets_year_unknown()}
		</h2>
		<ul class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
			{#each sets as set (set.code)}
				<li>
					<a
						href={setHref(set.code)}
						class="flex items-center gap-3 rounded-lg border border-border px-3 py-2 hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
					>
						<SetIcon uri={set.iconSvgUri} name={set.name} decorative class="size-7 shrink-0" />
						<span class="min-w-0">
							<span class="block truncate">{set.name}</span>
							<span class="block text-xs text-text-2">
								<span class="font-mono uppercase">{set.code}</span> ·
								{set.cardCount === 1
									? m.sets_card_count_one()
									: m.sets_card_count({ count: set.cardCount })}
							</span>
						</span>
					</a>
				</li>
			{/each}
		</ul>
	</section>
{/each}
