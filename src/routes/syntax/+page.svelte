<script lang="ts">
	import { resolve } from '$app/paths';
	import type { Path } from '$app/types';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale, localizeHref } from '#lib/paraglide/runtime.js';
	import { pageMeta } from '#lib/ui/seo.ts';
	import SeoHead from '#lib/ui/SeoHead.svelte';
	import { siteOrigin } from '#lib/ui/site-origin.ts';
	import { COLOR_GROUPS, searchPath, SYNTAX_OPERATORS, SYNTAX_RULES } from '#lib/ui/syntax.ts';

	const meta = $derived(
		pageMeta('/syntax', getLocale(), siteOrigin(), {
			title: m.syntax_title(),
			description: m.syntax_description()
		})
	);
	const href = (query: string) => resolve(localizeHref(searchPath(query)) as Path);
</script>

<SeoHead {meta} />

{#snippet example(query: string)}
	<a class="font-mono text-accent underline underline-offset-2 hover:text-text" href={href(query)}
		>{query}</a
	>
{/snippet}

<article class="mx-auto max-w-4xl">
	<h1 class="text-2xl font-semibold">{m.syntax_heading()}</h1>
	<p class="mt-2 text-text-2">{m.syntax_intro()}</p>

	<section class="mt-8" aria-labelledby="syntax-ops">
		<h2 id="syntax-ops" class="text-xl font-semibold">{m.syntax_ops_heading()}</h2>
		<div class="mt-3 overflow-x-auto">
			<table class="w-full min-w-xl border-collapse text-left text-sm">
				<thead class="text-text-2">
					<tr class="border-b border-border">
						<th scope="col" class="py-2 pr-4 font-normal">{m.syntax_col_key()}</th>
						<th scope="col" class="py-2 pr-4 font-normal">{m.syntax_col_meaning()}</th>
						<th scope="col" class="py-2 font-normal">{m.syntax_col_example()}</th>
					</tr>
				</thead>
				<tbody>
					{#each SYNTAX_OPERATORS as op (op.id)}
						<tr class="border-b border-border align-top">
							<th scope="row" class="py-2 pr-4 font-mono font-normal whitespace-nowrap">
								{op.keyLabel ? op.keyLabel() : op.keys.join(', ')}
							</th>
							<td class="py-2 pr-4">{op.meaning()}</td>
							<td class="py-2">{@render example(op.example)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>

	<section class="mt-10" aria-labelledby="syntax-rules">
		<h2 id="syntax-rules" class="text-xl font-semibold">{m.syntax_rules_heading()}</h2>
		<ul class="mt-3 space-y-3">
			{#each SYNTAX_RULES as rule (rule.id)}
				<li class="grid gap-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,16rem)] sm:gap-4">
					<span>{rule.meaning()}</span>
					<span>{@render example(rule.example)}</span>
				</li>
			{/each}
		</ul>
	</section>

	<section class="mt-10" aria-labelledby="syntax-colors">
		<h2 id="syntax-colors" class="text-xl font-semibold">{m.syntax_colors_heading()}</h2>
		<p class="mt-2 text-text-2">{m.syntax_colors_intro()}</p>
		<div class="mt-4 grid gap-6 md:grid-cols-2">
			{#each COLOR_GROUPS as group (group.id)}
				<div class="overflow-x-auto">
					<table class="w-full border-collapse text-left text-sm">
						<caption class="pb-1 text-left text-text-2">{group.title()}</caption>
						<thead class="sr-only">
							<tr>
								<th scope="col">{m.syntax_colors_name()}</th>
								<th scope="col">{m.syntax_colors_letters()}</th>
								<th scope="col">{m.syntax_col_example()}</th>
							</tr>
						</thead>
						<tbody>
							{#each group.rows as row (row.names[0])}
								<tr class="border-t border-border">
									<th scope="row" class="py-1.5 pr-3 font-normal">{row.names.join(' · ')}</th>
									<td class="py-1.5 pr-3 font-mono text-text-2">
										{#if row.letters}{row.letters}{:else if row.names[0] === 'c'}{m.syntax_colors_colorless()}{:else}{m.syntax_colors_multi()}{/if}
									</td>
									<td class="py-1.5">{@render example(`c:${row.names[0]}`)}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/each}
		</div>
	</section>
</article>
