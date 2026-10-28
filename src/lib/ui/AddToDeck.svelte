<script lang="ts">
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { useToasts } from './toast.svelte.ts';

	/**
	 * "Aggiungi a un deck" (fase 4 §6.2): un menu con i deck modificati di recente e "Nuovo deck";
	 * la scelta aggiunge una copia al mazzo. Dalla scheda carta passa la stampa che si sta guardando.
	 * Da mostrare solo con una sessione. `compact`: solo il "+" (sulle immagini dei risultati).
	 */
	let {
		card,
		compact = false
	}: {
		card: { oracleId: string; name: string; printingId?: string | null };
		compact?: boolean;
	} = $props();

	const toasts = useToasts();
	let menu: HTMLDetailsElement | undefined = $state();
	let decks: Array<{ id: string; name: string }> | null = $state(null);
	let busy = $state(false);

	async function load() {
		if (!menu?.open || decks) return;
		const res = await fetch(resolve('/api/me/decks/recent')).catch(() => null);
		decks = res?.ok ? (await res.json()).decks : [];
	}

	const json = (method: string, body: unknown) => ({
		method,
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});

	async function add(deck: { id: string; name: string } | null) {
		if (busy) return;
		busy = true;
		try {
			let target = deck;
			if (!target) {
				const res = await fetch(
					resolve('/api/me/decks'),
					json('POST', { name: m.add_to_deck_new() })
				);
				if (!res.ok) throw new Error(String(res.status));
				target = (await res.json()).deck as { id: string; name: string };
			}
			const res = await fetch(
				`${resolve('/api/me/decks/[id]', { id: target.id })}/cards`,
				json('PUT', {
					board: 'main',
					oracleId: card.oracleId,
					printingId: card.printingId ?? null,
					quantity: 1,
					add: true
				})
			);
			if (!res.ok) {
				const code = (await res.json().catch(() => null))?.error?.code;
				toasts.show(code === 'limit' ? m.editor_error_limit() : m.editor_error_generic(), {
					kind: 'error'
				});
				return;
			}
			toasts.show(m.add_to_deck_done({ name: card.name, deck: target.name }));
			decks = null; // the order of the recent ones changed
			if (menu) menu.open = false;
		} catch {
			toasts.show(m.editor_error_generic(), { kind: 'error' });
		} finally {
			busy = false;
		}
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || !menu?.open) return;
		menu.open = false;
		menu.querySelector('summary')?.focus();
	}
	function onpointerdown(event: PointerEvent) {
		if (menu?.open && !menu.contains(event.target as Node)) menu.open = false;
	}

	// Sui telefoni il menu è un pannello in fondo allo schermo: accanto al "+" uscirebbe dai bordi.
	const item =
		'block w-full truncate rounded px-3 py-1.5 text-left text-sm hover:bg-bg hover:text-accent';
</script>

<svelte:window {onkeydown} {onpointerdown} />

<details bind:this={menu} class="relative inline-block" ontoggle={load}>
	<summary
		class="cursor-pointer list-none rounded border border-border bg-surface text-sm font-medium hover:border-accent hover:text-accent [&::-webkit-details-marker]:hidden {compact
			? 'flex size-7 items-center justify-center bg-bg/85'
			: 'px-3 py-1.5'}"
		aria-label={m.add_to_deck_label({ name: card.name })}
		title={m.add_to_deck()}
	>
		{compact ? '+' : `+ ${m.add_to_deck()}`}
	</summary>
	<div
		class="absolute right-0 z-30 mt-1 w-56 rounded border border-border bg-surface p-1 shadow-lg max-sm:fixed max-sm:inset-x-4 max-sm:top-auto max-sm:bottom-4 max-sm:w-auto"
		aria-busy={busy}
	>
		{#if decks === null}
			<p class="px-3 py-1.5 text-sm text-text-2">{m.add_to_deck_loading()}</p>
		{:else}
			{#each decks as deck (deck.id)}
				<button type="button" class={item} disabled={busy} onclick={() => add(deck)}
					>{deck.name}</button
				>
			{/each}
		{/if}
		<button type="button" class="{item} text-accent" disabled={busy} onclick={() => add(null)}
			>+ {m.add_to_deck_new()}</button
		>
	</div>
</details>
