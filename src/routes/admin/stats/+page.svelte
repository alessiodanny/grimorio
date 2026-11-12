<script lang="ts">
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { Action } from '#lib/server/usage/repo.ts';
	import { localized } from '#lib/ui/localized.ts';
	import UsageChart from '#lib/ui/UsageChart.svelte';
	import type { PageProps } from './$types';

	/** «Numeri del sito» (spec fase 11 §4). */
	let { data }: PageProps = $props();

	const number = $derived(new Intl.NumberFormat(getLocale()));
	const ACTION_LABELS: Record<Action, () => string> = {
		pages: m.stats_pages,
		signups: m.stats_signups,
		decks: m.stats_decks,
		search: m.stats_search,
		nl: m.stats_nl,
		buy: m.stats_buy,
		scans: m.stats_scans,
		feedback: m.stats_feedback,
		push: m.stats_push,
		bots: m.stats_bots
	};
	const SECTION_LABELS: Record<string, () => string> = {
		home: m.stats_section_home,
		search: m.stats_section_search,
		card: m.stats_section_card,
		sets: m.stats_section_sets,
		syntax: m.stats_section_syntax,
		deck: m.stats_section_deck,
		decks: m.stats_section_decks,
		community: m.stats_section_community,
		budget: m.stats_section_budget,
		trial: m.stats_section_trial,
		collection: m.stats_section_collection,
		buy: m.stats_section_buy,
		wishlist: m.stats_section_wishlist,
		scan: m.stats_section_scan,
		notifications: m.stats_section_notifications,
		feedback: m.stats_section_feedback,
		account: m.stats_section_account,
		privacy: m.stats_section_privacy,
		other: m.stats_section_other
	};
	const actions = $derived(
		(Object.keys(ACTION_LABELS) as Action[])
			.filter((a) => a !== 'bots')
			.map((a) => ({ key: a, label: ACTION_LABELS[a](), ...data.numbers.totals[a] }))
	);
	const base = $derived(resolve(localized('/admin/stats')));
	const tab =
		'rounded px-2 py-1 text-sm aria-[current=page]:bg-surface aria-[current=page]:text-text text-text-2';
	const cell = 'py-1.5 pr-3 text-right tabular-nums';
</script>

<svelte:head>
	<title>{m.stats_title()} · {m.app_name()}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<article class="mx-auto max-w-3xl">
	<h1 class="text-2xl font-semibold">{m.stats_title()}</h1>
	<p class="mt-2 text-sm text-text-2">{m.stats_help()}</p>

	<table class="mt-6 w-full text-sm" data-testid="stats-actions">
		<thead class="text-text-2">
			<tr>
				<th class="py-1.5 text-left font-normal"></th>
				<th class="{cell} font-normal">{m.stats_week()}</th>
				<th class="{cell} font-normal">{m.stats_month()}</th>
			</tr>
		</thead>
		<tbody>
			{#each actions as a (a.key)}
				<tr class="border-t border-border">
					<th class="py-1.5 text-left font-normal">{a.label}</th>
					<td class={cell}>{number.format(a.week)}</td>
					<td class={cell}>{number.format(a.month)}</td>
				</tr>
			{/each}
		</tbody>
	</table>

	<section class="mt-8" aria-labelledby="chart-heading">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<h2 id="chart-heading" class="text-lg font-semibold">{m.stats_chart_heading()}</h2>
			<nav class="flex gap-1" aria-label={m.history_range_label()}>
				<a class={tab} href={base} aria-current={data.chartDays === 30 ? 'page' : undefined}
					>{m.history_range_30()}</a
				>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() in base, più la query -->
				<a
					class={tab}
					href="{base}?days=90"
					aria-current={data.chartDays === 90 ? 'page' : undefined}>{m.history_range_90()}</a
				>
			</nav>
		</div>
		<div class="mt-3">
			<UsageChart
				days={data.numbers.days}
				values={data.numbers.pages}
				label={m.stats_chart_label({ days: data.chartDays })}
				locale={getLocale()}
			/>
		</div>
	</section>

	<section class="mt-8" aria-labelledby="sections-heading">
		<h2 id="sections-heading" class="text-lg font-semibold">{m.stats_sections_heading()}</h2>
		{#if data.numbers.sections.length === 0}
			<p class="mt-2 text-sm text-text-2">{m.stats_none()}</p>
		{:else}
			<table class="mt-2 w-full text-sm" data-testid="stats-sections">
				<thead class="text-text-2">
					<tr>
						<th class="py-1.5 text-left font-normal"></th>
						<th class="{cell} font-normal">{m.stats_week()}</th>
						<th class="{cell} font-normal">{m.stats_month()}</th>
					</tr>
				</thead>
				<tbody>
					{#each data.numbers.sections as s (s.section)}
						<tr class="border-t border-border">
							<th class="py-1.5 text-left font-normal"
								>{(SECTION_LABELS[s.section] ?? SECTION_LABELS.other)()}</th
							>
							<td class={cell}>{number.format(s.week)}</td>
							<td class={cell}>{number.format(s.month)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
		<p class="mt-3 text-xs text-text-2">
			{m.stats_bots_note({
				week: number.format(data.numbers.totals.bots.week),
				month: number.format(data.numbers.totals.bots.month)
			})}
		</p>
	</section>
</article>
