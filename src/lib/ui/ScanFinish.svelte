<script lang="ts">
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { confirmable, confirmRows, totals, type ScanRow } from '#lib/scan/rows.ts';
	import { localized } from './localized.ts';

	/**
	 * The end of a burst (spec fase 10 parte H §3): «Aggiungi alla collezione» or «Aggiungi a un deck»
	 * (with «Aggiungi anche alla collezione»). Rows still to fix are left out only after a warning.
	 */
	let {
		rows,
		decks,
		ondone,
		onclear
	}: {
		rows: ScanRow[];
		decks: { id: string; name: string }[];
		/** `sent` was saved: those rows leave the list (what changed meanwhile stays). */
		ondone: (sent: ScanRow[]) => void;
		onclear: () => void;
	} = $props();

	type Target = 'collection' | 'deck';
	let target: Target | null = $state(null);
	let deckId = $state('');
	let alsoCollection = $state(true);
	let busy = $state(false);
	let message: { text: string; href?: string; link?: string; error?: boolean } | null =
		$state(null);
	let clearing = $state(false);

	const sum = $derived(totals(rows));
	const ready = $derived(confirmRows(rows));
	$effect(() => {
		if (!deckId && decks.length) deckId = decks[0].id;
	});

	async function send() {
		if (!target || busy || ready.length === 0) return;
		busy = true;
		message = null;
		// a snapshot: readings that end during the request, and changes made meanwhile, stay in the list
		const sent = confirmable(rows);
		const body = confirmRows(sent);
		const copies = body.reduce((n, r) => n + r.quantity, 0);
		try {
			const res = await fetch(resolve('/api/me/scan/confirm'), {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					target,
					...(target === 'deck' ? { deckId, alsoCollection } : {}),
					rows: body
				})
			});
			const answer = await res.json().catch(() => null);
			if (!res.ok) {
				const code = answer?.error?.code;
				message = {
					text:
						code === 'limit'
							? target === 'deck'
								? m.scan_deck_limit()
								: m.scan_collection_limit()
							: m.scan_confirm_failed(),
					error: true
				};
				return;
			}
			const deck = decks.find((d) => d.id === deckId);
			message =
				target === 'deck'
					? {
							text:
								m.scan_done_deck({ deck: deck?.name ?? '', count: copies }) +
								(answer?.collection === 'limit' ? ` ${m.scan_collection_limit()}` : ''),
							href: resolve(localized(`/deck/${deckId}`)),
							link: m.scan_open_deck()
						}
					: {
							text: m.scan_done_collection({ count: copies }),
							href: resolve(localized('/collection')),
							link: m.scan_open_collection()
						};
			target = null;
			ondone(sent);
		} catch {
			message = { text: m.scan_confirm_failed(), error: true };
		} finally {
			busy = false;
		}
	}

	const button =
		'rounded border border-accent bg-surface px-4 py-2 font-medium text-accent hover:bg-bg disabled:cursor-not-allowed disabled:opacity-50';
	const small =
		'rounded border border-border px-3 py-1.5 text-sm text-text-2 hover:border-accent hover:text-accent';
</script>

<section class="mt-4" aria-label={m.scan_add_collection()}>
	<div class="flex flex-wrap gap-2">
		<button
			type="button"
			class={button}
			disabled={busy || ready.length === 0}
			aria-pressed={target === 'collection'}
			onclick={() => (target = 'collection')}>{m.scan_add_collection()}</button
		>
		<button
			type="button"
			class={button}
			disabled={busy || ready.length === 0}
			aria-pressed={target === 'deck'}
			onclick={() => (target = 'deck')}>{m.scan_add_deck()}</button
		>
		{#if rows.length > 0}
			<button type="button" class="{small} sm:ml-auto" onclick={() => (clearing = true)}
				>{m.scan_clear()}</button
			>
		{/if}
	</div>

	{#if clearing}
		<div
			class="mt-3 rounded border border-border p-3 text-sm"
			role="alertdialog"
			aria-live="polite"
		>
			<p>{m.scan_clear_confirm()}</p>
			<div class="mt-2 flex gap-2">
				<button
					type="button"
					class={small}
					onclick={() => {
						clearing = false;
						message = null;
						onclear();
					}}>{m.scan_clear_yes()}</button
				>
				<button type="button" class={small} onclick={() => (clearing = false)}
					>{m.scan_cancel()}</button
				>
			</div>
		</div>
	{/if}

	{#if target}
		<div class="mt-3 rounded border border-border p-3 text-sm" data-testid="scan-finish">
			{#if target === 'deck'}
				{#if decks.length === 0}
					<p>{m.scan_no_decks()}</p>
				{:else}
					<label class="flex flex-wrap items-center gap-2">
						{m.scan_deck_label()}
						<select class="rounded border border-border bg-bg px-2 py-1" bind:value={deckId}>
							{#each decks as deck (deck.id)}<option value={deck.id}>{deck.name}</option>{/each}
						</select>
					</label>
					<label class="mt-2 flex items-center gap-2">
						<input type="checkbox" bind:checked={alsoCollection} />
						{m.scan_also_collection()}
					</label>
					<p class="mt-2 text-text-2">{m.scan_no_foil_deck()}</p>
				{/if}
			{/if}
			{#if sum.unresolved > 0}
				<p class="mt-2 font-medium" role="status">
					{sum.unresolved === 1 ? m.scan_exclude_one() : m.scan_exclude({ count: sum.unresolved })}
				</p>
			{/if}
			<div class="mt-3 flex flex-wrap gap-2">
				<button
					type="button"
					class={button}
					disabled={busy || (target === 'deck' && decks.length === 0)}
					onclick={send}
					>{sum.unresolved > 0
						? m.scan_exclude_continue()
						: target === 'deck'
							? m.scan_deck_go()
							: m.scan_add_collection()}</button
				>
				<button type="button" class={small} onclick={() => (target = null)}
					>{m.scan_cancel()}</button
				>
			</div>
		</div>
	{/if}

	{#if message}
		<p class="mt-3 text-sm {message.error ? 'text-danger' : ''}" role="status">
			{message.text}
			{#if message.href}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- già con resolve() -->
				<a class="underline hover:text-accent" href={message.href}>{message.link}</a>
			{/if}
		</p>
	{/if}
</section>
