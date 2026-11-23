<script lang="ts">
	import { resolve } from '$app/paths';
	import { applySwaps, newProblems } from '#lib/budget/apply.ts';
	import { spendWith, type PlanRow } from '#lib/budget/plan.ts';
	import { formatName } from '#lib/deck/format-names.ts';
	import { checkLegality } from '#lib/deck/legality.ts';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import BudgetSwap from '#lib/ui/BudgetSwap.svelte';
	import { legalityMessage } from '#lib/ui/legality-message.ts';
	import { page } from '$app/state';
	import { localized, pathOf } from '#lib/ui/localized.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const view = $derived(data.loading ? null : data.view);
	const euroFormat = $derived(
		new Intl.NumberFormat(getLocale(), { style: 'currency', currency: 'EUR' })
	);
	const euro = (cents: number) => euroFormat.format(cents / 100);

	/** The user's choices; until they touch a card, the proposal of the server (it works without JS too). */
	let picked = $state<Record<string, string>>({});
	$effect(() => {
		void view;
		picked = {};
	});
	const choiceOf = (oracleId: string, proposed: string | null) =>
		picked[oracleId] ?? proposed ?? 'keep';

	const chosen = $derived(
		new Map(
			(view?.rows ?? []).flatMap((r) => {
				const pick = choiceOf(r.oracleId, r.proposed);
				return pick === 'keep' ? [] : [[r.oracleId, pick] as const];
			})
		)
	);
	const planRows = $derived<PlanRow[]>(
		(view?.rows ?? []).map((r) => ({
			key: r.oracleId,
			toBuy: r.toBuy,
			price: r.price,
			alternatives: r.alternatives.map((a) => ({ key: a.oracleId, price: a.price, score: a.score }))
		}))
	);
	const now = $derived(view ? spendWith(planRows, chosen, view.fixed) : 0);
	const problems = $derived.by(() => {
		if (!view?.format) return [];
		const facts = new Map(
			view.rows.flatMap((row) => {
				const alt = row.alternatives.find((a) => a.oracleId === chosen.get(row.oracleId));
				return alt ? [[row.oracleId, alt.facts] as const] : [];
			})
		);
		const after = applySwaps(view.entries, facts, view.owned);
		return newProblems(view.problems, checkLegality(view.format, after).problems);
	});
	const summary = $derived(
		view
			? [
					view.before > now ? m.budget_saving({ amount: euro(view.before - now) }) : null,
					m.budget_cap({ amount: euro(view.capCents) }),
					now <= view.capCents
						? m.budget_within()
						: m.budget_over({ amount: euro(now - view.capCents) })
				]
					.filter(Boolean)
					.join(' · ')
			: ''
	);
	const proposedRows = $derived((view?.rows ?? []).filter((r) => r.proposed !== null));
	const otherRows = $derived((view?.rows ?? []).filter((r) => r.proposed === null));

	/** fase 8: «Qualcosa non torna? Segnalalo». */
	const reportHref = $derived(
		`${resolve(localized('/feedback'))}?kind=problem&from=${encodeURIComponent(pathOf(page.url))}`
	);
	const input = 'rounded border border-border bg-bg px-3 py-1.5 text-text';
	const label = 'flex flex-col gap-1 text-sm';
	const button =
		'rounded border border-accent bg-surface px-4 py-2 font-medium text-accent hover:bg-bg disabled:cursor-not-allowed disabled:opacity-50';
</script>

<svelte:head>
	<title>{m.budget_title()} · {m.app_name()}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

{#if !view}
	<h1 class="text-2xl font-semibold">{m.budget_title()}</h1>
	<p class="mt-4 text-text-2">{m.decks_loading()}</p>
{:else}
	{@const deckHref = resolve(localized(`/deck/${view.deck.id}/${view.deck.slug}`))}
	<article class="mx-auto max-w-3xl">
		<a href={deckHref} class="text-sm text-text-2 hover:text-accent">← {m.budget_back()}</a>
		<h1 class="mt-2 text-2xl font-semibold break-words">
			{m.budget_heading({ name: view.deck.name })}
		</h1>
		<p class="mt-2 text-sm text-text-2">{m.budget_help()}</p>

		<form method="GET" class="mt-6 grid gap-4 sm:grid-cols-3 sm:items-end">
			<label class={label}>
				{m.budget_cap_budget()}
				<input
					name="budget"
					inputmode="decimal"
					autocomplete="off"
					class={input}
					value={view.cap.kind === 'budget' ? (view.cap.cents / 100).toFixed(2) : ''}
				/>
			</label>
			<label class={label}>
				{m.budget_cap_reduce()}
				<input
					name="reduce"
					type="number"
					min="1"
					max="90"
					class={input}
					value={view.cap.kind === 'reduce' ? view.cap.percent : 50}
				/>
			</label>
			{#if !view.deck.format}
				<label class={label}>
					{m.budget_format()}
					<select name="format" class={input} value={view.format ?? ''} required>
						<option value="" disabled>—</option>
						{#each data.formats as format (format)}
							<option value={format}>{formatName(format)}</option>
						{/each}
					</select>
				</label>
			{/if}
			<div>
				<button class="w-full {button} sm:w-auto">{m.budget_submit()}</button>
			</div>
			<p class="text-xs text-text-2 sm:col-span-3">{m.budget_cap_hint()}</p>
		</form>

		{#if !view.format}
			<p class="mt-6 text-sm" role="alert">{m.budget_format_needed()}</p>
		{:else}
			<section class="mt-8 rounded-lg border border-accent p-4" aria-live="polite">
				<dl class="grid gap-3 sm:grid-cols-2">
					<div>
						<dt class="text-sm text-text-2">{m.budget_before()}</dt>
						<dd class="text-xl font-semibold tabular-nums">{euro(view.before)}</dd>
					</div>
					<div>
						<dt class="text-sm text-text-2">{m.budget_after()}</dt>
						<dd class="text-3xl font-semibold tabular-nums" data-testid="budget-total">
							{euro(now)}
						</dd>
					</div>
				</dl>
				<p class="mt-2 text-sm">{summary}</p>
				{#if !view.reached}
					<p class="mt-1 text-sm text-text-2">{m.budget_not_reached()}</p>
				{/if}
			</section>

			<form method="POST" action="?/save" class="mt-6">
				<input type="hidden" name="format" value={view.format} />
				{#if view.rows.length === 0}
					<p class="text-sm">{m.budget_none()}</p>
				{/if}
				{#each [{ title: m.budget_proposed_title(), rows: proposedRows }, { title: m.budget_others_title(), rows: otherRows }] as group (group.title)}
					{#if group.rows.length}
						<h2 class="mt-6 text-lg font-semibold">{group.title}</h2>
						<div class="mt-2 flex flex-col gap-3">
							{#each group.rows as row (row.oracleId)}
								<BudgetSwap
									{row}
									{euro}
									choice={choiceOf(row.oracleId, row.proposed)}
									onchoose={(value) => (picked[row.oracleId] = value)}
								/>
							{/each}
						</div>
					{/if}
				{/each}

				{#if problems.length}
					<div class="mt-6 text-sm" role="alert">
						<p class="font-medium">{m.budget_illegal()}</p>
						<ul class="mt-1 list-disc pl-5">
							{#each problems as problem, i (i)}
								<li>{legalityMessage(problem)}</li>
							{/each}
						</ul>
					</div>
				{/if}
				{#if form?.error}
					<div class="mt-6 text-sm" role="alert">
						{#if form.error === 'illegal'}
							<p class="font-medium">{m.budget_illegal()}</p>
							<ul class="mt-1 list-disc pl-5">
								{#each form.problems as problem, i (i)}
									<li>{legalityMessage(problem)}</li>
								{/each}
							</ul>
						{:else if form.error === 'limit'}
							{m.budget_error_limit({ max: form.max })}
						{:else if form.error === 'invalid'}
							{m.budget_error_invalid()}
						{:else}
							{m.budget_error_loading()}
						{/if}
					</div>
				{/if}

				{#if view.rows.length}
					<div class="mt-6">
						{#if data.signedIn}
							<button
								class="w-full {button} sm:w-auto"
								disabled={chosen.size === 0 || problems.length > 0}>{m.budget_save()}</button
							>
						{:else}
							<p class="text-sm">
								<a class="text-accent hover:underline" href={resolve(localized('/login'))}
									>{m.budget_sign_in()}</a
								>
							</p>
						{/if}
					</div>
				{/if}
			</form>

			<ul class="mt-8 list-disc pl-5 text-sm text-text-2">
				<li>{m.budget_note_prices()}</li>
				{#if view.owned}<li>{m.budget_note_owned()}</li>{/if}
				{#if view.noPrice}<li>{m.budget_no_price({ count: view.noPrice })}</li>{/if}
				<li>
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() in reportHref, più la query -->
					<a class="underline hover:text-accent" href={reportHref} rel="nofollow"
						>{m.feedback_report_link()}</a
					>
				</li>
			</ul>
		{/if}
	</article>
{/if}
