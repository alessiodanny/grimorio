<script lang="ts">
	import { onMount } from 'svelte';
	import {
		drawCard,
		landsInHand,
		mulligan,
		newHand,
		putOnBottom,
		type HandState
	} from '#lib/deck/trial/hand.ts';
	import { cryptoRng } from '#lib/deck/trial/random.ts';
	import type { TrialCard, TrialDeck } from '#lib/deck/trial/types.ts';
	import * as m from '#lib/paraglide/messages.js';

	/**
	 * The trial hand played by hand (spec fase 10 §6.2): new hand, London mulligan, draw, on the play
	 * or on the draw; the commanders aside, always visible. Shuffled with `crypto.getRandomValues`.
	 */
	let { deck }: { deck: TrialDeck } = $props();

	const rng = cryptoRng();
	const commander = $derived(deck.commanders.length > 0);
	let onThePlay = $state(true);
	// dealt in the browser only: a hand shuffled on the server would not be the one played here
	let game = $state<HandState | null>(null);
	const deal = () => (game = newHand(deck, onThePlay, rng));
	onMount(deal);

	const status = $derived(
		game &&
			m.trial_status({
				when: game.turn === 0 ? m.trial_opening() : m.trial_turn({ turn: game.turn }),
				library: game.library.length,
				lands: landsInHand(game, deck)
			})
	);
	const button =
		'rounded border border-accent bg-surface px-4 py-2 font-medium text-accent hover:bg-bg disabled:cursor-not-allowed disabled:opacity-50';
	const radio = 'flex items-center gap-1.5 text-sm';
</script>

{#snippet face(card: TrialCard)}
	{#if card.image}
		<img
			src={card.image}
			alt={card.name}
			width="146"
			height="204"
			loading="lazy"
			class="aspect-[146/204] w-full rounded-[4.5%] bg-surface"
		/>
	{:else}
		<span
			class="flex aspect-[146/204] w-full items-center justify-center rounded border border-border bg-surface p-1 text-center text-xs"
			>{card.name}</span
		>
	{/if}
{/snippet}

{#if game}
	<div class="flex flex-wrap items-center gap-2">
		<button type="button" class={button} onclick={deal}>{m.trial_new_hand()}</button>
		<button
			type="button"
			class={button}
			disabled={game.turn !== 0 || game.toBottom > 0}
			onclick={() => (game = mulligan(game!, commander, rng))}>{m.trial_mulligan()}</button
		>
		<button
			type="button"
			class={button}
			disabled={game.toBottom > 0}
			onclick={() => (game = drawCard(game!))}>{m.trial_draw()}</button
		>
		<div role="radiogroup" aria-label={m.trial_order()} class="flex gap-3 sm:ml-auto">
			{#each [true, false] as play (play)}
				<label class={radio}>
					<input
						type="radio"
						name="trial-order"
						checked={onThePlay === play}
						onchange={() => {
							onThePlay = play;
							deal();
						}}
					/>
					{play ? m.trial_on_play() : m.trial_on_draw()}
				</label>
			{/each}
		</div>
	</div>

	<p class="mt-3 text-sm text-text-2 tabular-nums" data-testid="trial-status" aria-live="polite">
		{status}
	</p>
	{#if game.toBottom > 0}
		<p class="mt-1 text-sm font-medium" role="status">
			{game.toBottom === 1 ? m.trial_bottom_one() : m.trial_bottom_many({ n: game.toBottom })}
		</p>
	{:else if commander && game.turn === 0 && game.mulligans === 0}
		<p class="mt-1 text-xs text-text-2">{m.trial_free_mulligan()}</p>
	{/if}

	<ul
		class="mt-3 grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2"
		data-testid="trial-hand"
	>
		{#each game.hand as cardIndex, position (`${position}-${cardIndex}`)}
			{@const card = deck.cards[cardIndex]}
			<li>
				{#if game.toBottom > 0}
					<button
						type="button"
						class="block w-full rounded hover:opacity-80 focus-visible:outline-2"
						data-testid="hand-card"
						aria-label={m.trial_put_bottom({ name: card.name })}
						onclick={() => (game = putOnBottom(game!, position))}>{@render face(card)}</button
					>
				{:else}
					<div data-testid="hand-card">{@render face(card)}</div>
				{/if}
			</li>
		{/each}
	</ul>

	{#if commander}
		<h3 class="mt-4 text-sm font-semibold">{m.trial_commander()}</h3>
		<ul class="mt-2 grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2">
			{#each deck.commanders as card (card.oracleId)}
				<li>{@render face(card)}</li>
			{/each}
		</ul>
	{/if}
{/if}
