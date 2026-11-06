<script lang="ts">
	import { resolve } from '$app/paths';
	import type { TrialStats } from '#lib/deck/trial/simulate.ts';
	import { newSeed } from '#lib/deck/trial/random.ts';
	import type { TrialCard, TrialDeck } from '#lib/deck/trial/types.ts';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import KeyCards from '#lib/ui/KeyCards.svelte';
	import TrialHand from '#lib/ui/TrialHand.svelte';
	import TrialStatsView from '#lib/ui/TrialStats.svelte';
	import { localized } from '#lib/ui/localized.ts';
	import type { PageProps } from './$types';

	/**
	 * The trial hand of a deck (spec fase 10 §6): by hand, and the statistics of 10,000 games
	 * simulated in a Web Worker; the key cards the owner stars; how the simulation plays.
	 */
	let { data }: PageProps = $props();

	const ready = $derived(data.loading ? null : data);
	const enough = $derived(!!ready && ready.copies >= 7);

	/** The stars as the page shows them; changed at once, put back if saving fails. */
	let keys = $derived<string[]>(
		ready ? ready.trial.cards.filter((c) => c.key).map((c) => c.oracleId) : []
	);
	const deck = $derived<TrialDeck | null>(
		ready
			? {
					...ready.trial,
					cards: ready.trial.cards.map((c) => ({ ...c, key: keys.includes(c.oracleId) }))
				}
			: null
	);

	let stats = $state<TrialStats | null>(null);
	let ms = $state<number | null>(null);
	$effect(() => {
		if (!deck || !enough) return;
		const request = { deck: $state.snapshot(deck) as TrialDeck, seed: newSeed() };
		let worker: Worker | null = null;
		let stopped = false;
		stats = null;
		ms = null;
		const start = performance.now();
		// created only in the browser, and only once the page is there
		void import('../../../../lib/deck/trial/stats.worker.ts?worker').then(
			({ default: StatsWorker }) => {
				if (stopped) return;
				worker = new StatsWorker();
				worker.onmessage = (event: MessageEvent<TrialStats>) => {
					stats = event.data;
					ms = Math.round(performance.now() - start);
					worker?.terminate();
				};
				worker.postMessage(request);
			}
		);
		return () => {
			stopped = true;
			worker?.terminate();
		};
	});

	const setKey = (oracleId: string, key: boolean) => {
		keys = key
			? [...keys.filter((k) => k !== oracleId), oracleId]
			: keys.filter((k) => k !== oracleId);
	};

	function manaLabel(card: TrialCard): string | null {
		const mana = card.mana;
		const amount = (n: number, colors: string[]) =>
			colors.length === 1 && colors[0] === 'C'
				? n === 1
					? m.trial_mana_colorless_one()
					: m.trial_mana_colorless_many({ amount: n })
				: m.trial_mana_amount({ amount: n });
		if (mana.kind === 'rock') return m.trial_mana_now({ what: amount(mana.amount, mana.colors) });
		if (mana.kind === 'dork') return m.trial_mana_next({ what: amount(mana.amount, mana.colors) });
		if (mana.kind === 'ramp')
			return m.trial_mana_next({
				what:
					mana.lands === 1 ? m.trial_mana_ramp_one() : m.trial_mana_ramp_many({ lands: mana.lands })
			});
		if (mana.kind === 'land' && mana.fetch)
			return mana.tapped ? m.trial_mana_fetch_tapped() : m.trial_mana_fetch();
		return null;
	}
	const manaCards = $derived(
		(deck ? [...deck.commanders, ...deck.cards] : []).flatMap((card) => {
			const label = manaLabel(card);
			return label ? [{ card, label }] : [];
		})
	);
	const h2 = 'mt-8 text-lg font-semibold';
</script>

<svelte:head>
	<title>{m.trial_title()} · {data.loading ? data.name : data.deck.name} · {m.app_name()}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

{#if !ready || !deck}
	<h1 class="text-2xl font-semibold">{m.trial_title()}</h1>
	<p class="mt-4 text-text-2">{m.decks_loading()}</p>
{:else}
	<article class="mx-auto max-w-3xl">
		<a
			href={resolve(localized(`/deck/${ready.deck.id}/${ready.deck.slug}`))}
			class="text-sm text-text-2 hover:text-accent">← {m.trial_back()}</a
		>
		<h1 class="mt-2 text-2xl font-semibold">{m.trial_title()}</h1>
		<p class="mt-1 break-words text-text-2">{m.trial_of_deck({ name: ready.deck.name })}</p>
		{#if ready.unknown > 0}
			<p class="mt-2 text-sm text-text-2">{m.trial_unknown({ n: ready.unknown })}</p>
		{/if}
		<noscript><p class="mt-4 font-medium">{m.trial_noscript()}</p></noscript>

		{#if !enough}
			<p class="mt-6" role="status">{m.trial_too_few()}</p>
		{:else}
			<section aria-labelledby="trial-hand-heading">
				<h2 id="trial-hand-heading" class={h2}>{m.trial_hand_heading()}</h2>
				<div class="mt-3"><TrialHand {deck} /></div>
			</section>

			<section aria-labelledby="trial-stats-heading">
				<h2 id="trial-stats-heading" class={h2}>{m.trial_stats_heading()}</h2>
				<div data-testid="trial-stats" data-ms={ms ?? undefined} aria-busy={!stats}>
					{#if stats}
						<TrialStatsView {stats} locale={getLocale()} />
					{:else}
						<p class="mt-2 text-text-2" aria-live="polite">{m.trial_computing()}</p>
					{/if}
				</div>
			</section>

			<section aria-labelledby="trial-keys-heading">
				<h2 id="trial-keys-heading" class={h2}>{m.trial_keys_heading()}</h2>
				<KeyCards
					cards={deck.cards}
					{keys}
					isOwner={ready.isOwner}
					deckId={ready.deck.id}
					commander={deck.commanders.length > 0}
					onchange={setKey}
				/>
			</section>
		{/if}

		<section aria-labelledby="trial-how-heading">
			<h2 id="trial-how-heading" class={h2}>{m.trial_how_heading()}</h2>
			<ul class="mt-2 list-disc space-y-1 pl-5 text-sm">
				<li>{m.trial_how_turn()}</li>
				<li>{m.trial_how_ignored()}</li>
				<li>{m.trial_how_lands()}</li>
				<li>{m.trial_how_sources()}</li>
				<li>{m.trial_how_text()}</li>
			</ul>
			<h3 class="mt-4 text-sm font-semibold">{m.trial_mana_heading()}</h3>
			<ul class="mt-1 text-sm" data-testid="trial-mana">
				{#each manaCards as { card, label } (card.oracleId)}
					<li><span class="font-medium">{card.name}</span>: {label}</li>
				{:else}
					<li class="text-text-2">{m.trial_mana_none()}</li>
				{/each}
			</ul>
		</section>
	</article>
{/if}
