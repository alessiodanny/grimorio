<script lang="ts">
	import { resolve } from '$app/paths';
	import type { TrialCard } from '#lib/deck/trial/types.ts';
	import * as m from '#lib/paraglide/messages.js';

	/**
	 * Key cards of the trial page (spec fase 10 §6.3): the owner stars up to 5 cards of the main deck,
	 * saved with the deck; everyone else sees the owner's stars and cannot change them.
	 */
	let {
		cards,
		keys,
		isOwner,
		deckId,
		commander,
		onchange
	}: {
		cards: TrialCard[];
		keys: string[];
		isOwner: boolean;
		deckId: string;
		commander: boolean;
		onchange: (oracleId: string, key: boolean) => void;
	} = $props();

	const MAX = 5;
	let problem = $state<string | null>(null);
	const choices = $derived(
		cards.filter((c) => c.mana.kind !== 'land').sort((a, b) => a.name.localeCompare(b.name))
	);
	const starred = $derived(choices.filter((c) => keys.includes(c.oracleId)));

	async function toggle(card: TrialCard) {
		const key = !keys.includes(card.oracleId);
		problem = null;
		onchange(card.oracleId, key);
		try {
			const response = await fetch(resolve('/api/me/decks/[id]/key', { id: deckId }), {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ oracleId: card.oracleId, key })
			});
			if (response.ok) return;
			const body = (await response.json().catch(() => null)) as {
				error?: { code?: string };
			} | null;
			problem = body?.error?.code === 'limit' ? m.trial_key_limit() : m.trial_key_error();
		} catch {
			problem = m.trial_key_error();
		}
		onchange(card.oracleId, !key);
	}
</script>

{#if commander}
	<p class="mt-1 text-sm text-text-2">{m.trial_keys_commander()}</p>
{/if}
{#if isOwner}
	<p class="mt-1 text-sm text-text-2">{m.trial_keys_pick()}</p>
	<ul class="mt-2 flex flex-wrap gap-2">
		{#each choices as card (card.oracleId)}
			{@const on = keys.includes(card.oracleId)}
			<li>
				<button
					type="button"
					class="flex items-center gap-1.5 rounded border px-2 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50 {on
						? 'border-accent text-accent'
						: 'border-border text-text-2 hover:border-accent'}"
					aria-pressed={on}
					aria-label={m.trial_key_star({ name: card.name })}
					disabled={!on && keys.length >= MAX}
					onclick={() => toggle(card)}
					><span aria-hidden="true">{on ? '★' : '☆'}</span>{card.name}</button
				>
			</li>
		{/each}
	</ul>
	{#if problem}<p class="mt-2 text-sm text-danger" role="alert">{problem}</p>{/if}
{:else}
	<p class="mt-1 text-sm text-text-2">{m.trial_keys_owner()}</p>
	{#if starred.length}
		<ul class="mt-2 flex flex-wrap gap-2 text-sm">
			{#each starred as card (card.oracleId)}
				<li class="rounded border border-border px-2 py-1">
					<span aria-hidden="true">★</span>
					{card.name}
				</li>
			{/each}
		</ul>
	{:else}
		<p class="mt-1 text-sm text-text-2">{m.trial_keys_none()}</p>
	{/if}
{/if}
