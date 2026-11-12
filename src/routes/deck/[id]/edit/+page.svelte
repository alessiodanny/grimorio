<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import * as m from '#lib/paraglide/messages.js';
	import { formatName } from '#lib/deck/format-names.ts';
	import { DECK_TAGS, MAX_DECK_TAGS } from '#lib/deck/tags.ts';
	import { DECK_TAG_LABELS } from '#lib/ui/deck-tags.ts';
	import { FORMAT_RULES } from '#lib/deck/formats.ts';
	import { BOARDS, type Board } from '#lib/deck/types.ts';
	import { DeckEditor, type EditorError, type EditorRow } from '#lib/ui/deck-editor.svelte.ts';
	import DeckList from '#lib/ui/DeckList.svelte';
	import DeckStats from '#lib/ui/DeckStats.svelte';
	import EditorSearch from '#lib/ui/EditorSearch.svelte';
	import MissingCards from '#lib/ui/MissingCards.svelte';
	import { localized } from '#lib/ui/localized.ts';
	import PrintingPicker from '#lib/ui/PrintingPicker.svelte';
	import { useToasts } from '#lib/ui/toast.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const toasts = useToasts();
	const ERRORS: Record<EditorError, () => string> = {
		limit: m.editor_error_limit,
		'not-found': m.editor_error_not_found,
		invalid: m.editor_error_generic,
		network: m.editor_error_generic
	};
	// Lo stato dell'editor nasce dai dati della pagina; dopo, è l'editor a tenerli (e a salvarli).
	const editor = $derived(
		data.loading
			? null
			: new DeckEditor(
					{ fields: { ...data.fields }, rows: data.rows, owned: data.owned },
					{
						base: resolve('/api/me/decks/[id]', { id: data.id }),
						onerror: (error) => toasts.show(ERRORS[error](), { kind: 'error' })
					}
				)
	);

	const BOARD_LABELS: Record<Board, () => string> = {
		commander: m.board_commander,
		main: m.board_main,
		side: m.board_side,
		maybe: m.board_maybe
	};
	/** In un formato con comandante, l'identità dei comandanti per il filtro della ricerca. */
	const identity = $derived.by(() => {
		if (!editor?.fields.format || !FORMAT_RULES[editor.fields.format]?.commander) return null;
		const commanders = editor.rows.filter((r) => r.board === 'commander' && r.card);
		if (!commanders.length) return null;
		return [...new Set(commanders.flatMap((r) => [...r.card!.identity]))].join('');
	});

	let picking: EditorRow | null = $state(null);
	let replaceText = $state('');

	async function saveText(field: 'name' | 'description', value: string) {
		if (!editor || editor.fields[field] === value) return;
		if (field === 'name' && !value.trim()) return;
		await editor.saveFields({ [field]: value });
	}

	async function remove() {
		if (!editor || data.loading) return;
		if (!confirm(m.editor_delete_confirm({ name: editor.fields.name }))) return;
		const res = await fetch(resolve('/api/me/decks/[id]', { id: data.id }), { method: 'DELETE' });
		if (res.ok) await goto(resolve(localized('/decks')));
		else toasts.show(m.editor_error_generic(), { kind: 'error' });
	}

	async function replace() {
		if (data.loading || !replaceText.trim()) return;
		const res = await fetch(`${resolve('/api/me/decks/[id]', { id: data.id })}/import`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ text: replaceText })
		});
		if (!res.ok) {
			toasts.show(m.editor_error_generic(), { kind: 'error' });
			return;
		}
		replaceText = '';
		toasts.show(m.editor_replaced());
		await invalidateAll();
	}

	/** Key cards of the trial hand (fase 10 §6.3): at most 5. */
	const keyCount = $derived(editor ? editor.rows.filter((r) => r.isKey).length : 0);
	const input = 'w-full rounded border border-border bg-bg px-3 py-1.5 text-text';
	const small =
		'flex size-6 items-center justify-center rounded border border-border text-text-2 hover:border-accent hover:text-accent';
</script>

<svelte:head>
	<title
		>{m.editor_title({ name: data.loading ? data.name : (editor?.fields.name ?? '') })} · {m.app_name()}</title
	>
	<meta name="robots" content="noindex" />
</svelte:head>

{#if data.loading || !editor}
	<h1 class="text-2xl font-semibold">{data.loading ? data.name : ''}</h1>
	<p class="mt-4 text-text-2">{m.decks_loading()}</p>
{:else}
	<header class="flex flex-wrap items-end gap-3">
		<label class="flex min-w-60 flex-1 flex-col gap-1 text-sm">
			{m.editor_name()}
			<input
				class="{input} text-lg font-semibold"
				value={editor.fields.name}
				maxlength="100"
				required
				onchange={(e) => saveText('name', e.currentTarget.value.trim())}
			/>
		</label>
		<label class="flex flex-col gap-1 text-sm">
			{m.editor_format()}
			<select
				class={input}
				value={editor.fields.format ?? ''}
				onchange={(e) => editor.saveFields({ format: e.currentTarget.value || null })}
			>
				<option value="">{m.decks_no_format()}</option>
				{#each data.formats as format (format)}
					<option value={format}>{formatName(format)}</option>
				{/each}
			</select>
		</label>
		<label class="flex flex-col gap-1 text-sm">
			{m.editor_visibility()}
			<select
				class={input}
				value={editor.fields.visibility}
				onchange={(e) =>
					editor.saveFields({ visibility: e.currentTarget.value as 'private' | 'public' })}
			>
				<option value="private">{m.editor_visibility_private()}</option>
				<option value="public">{m.editor_visibility_public()}</option>
			</select>
		</label>
		<div class="flex items-center gap-3 pb-1.5 text-sm">
			<span class="text-text-2" role="status"
				>{editor.saving ? m.editor_saving() : m.editor_saved()}</span
			>
			<a
				class="rounded border border-border bg-surface px-3 py-1.5 font-medium hover:border-accent hover:text-accent"
				href={resolve(localized(`/deck/${data.id}/${data.slug}`))}
				data-sveltekit-reload>{m.editor_view()}</a
			>
		</div>
	</header>
	<fieldset class="mt-3 text-sm">
		<legend>{m.editor_tags()}</legend>
		<p class="text-xs text-text-2">{m.editor_tags_hint()}</p>
		<div class="mt-1.5 flex flex-wrap gap-1.5">
			{#each DECK_TAGS as tag (tag)}
				{@const on = editor.fields.tags.includes(tag)}
				<button
					type="button"
					class="rounded-full border px-2.5 py-0.5 text-xs disabled:opacity-40 {on
						? 'border-accent bg-surface text-text'
						: 'border-border text-text-2 hover:border-accent'}"
					aria-pressed={on}
					disabled={!on && editor.fields.tags.length >= MAX_DECK_TAGS}
					onclick={() =>
						editor.saveFields({
							tags: on
								? editor.fields.tags.filter((t) => t !== tag)
								: DECK_TAGS.filter((t) => t === tag || editor.fields.tags.includes(t))
						})}>{DECK_TAG_LABELS[tag]()}</button
				>
			{/each}
		</div>
	</fieldset>
	<label class="mt-3 flex flex-col gap-1 text-sm">
		{m.editor_description()}
		<textarea
			class="{input} min-h-16"
			rows="2"
			maxlength="5000"
			placeholder={m.editor_description_placeholder()}
			value={editor.fields.description}
			onchange={(e) => saveText('description', e.currentTarget.value)}></textarea>
	</label>

	<div class="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
		<div class="min-w-0">
			{#if editor.rows.length}
				<div class="mb-4">
					<MissingCards
						missing={editor.missing}
						affiliate={data.affiliate}
						filename={`${data.slug}-missing.txt`}
					/>
				</div>
				<DeckList entries={editor.rows} columns={false} owned={editor.owned}>
					{#snippet actions(row: EditorRow)}
						{@const name = row.card?.name ?? row.cardName}
						<span class="flex shrink-0 items-center gap-1 max-sm:ml-auto">
							<button
								type="button"
								class={small}
								aria-label={m.editor_less({ name })}
								onclick={() => editor.setQuantity(row.board, row.oracleId, row.quantity - 1)}
								>−</button
							>
							<button
								type="button"
								class={small}
								aria-label={m.editor_more({ name })}
								onclick={() => editor.setQuantity(row.board, row.oracleId, row.quantity + 1)}
								>+</button
							>
							{#if row.board === 'main' && row.card && !row.card.types.includes('land')}
								<button
									type="button"
									class="{small} aria-pressed:border-accent aria-pressed:text-accent"
									aria-label={m.trial_key_star({ name })}
									aria-pressed={!!row.isKey}
									disabled={!row.isKey && keyCount >= 5}
									onclick={() => editor.setKey(row.oracleId, !row.isKey)}
									>{row.isKey ? '★' : '☆'}</button
								>
							{/if}
							<select
								class="h-6 w-8 rounded border border-border bg-bg text-xs text-text-2"
								aria-label={m.editor_move({ name })}
								value={row.board}
								onchange={(e) =>
									editor.move(row.oracleId, row.board, e.currentTarget.value as Board)}
							>
								{#each BOARDS as board (board)}
									<option value={board}>{BOARD_LABELS[board]()}</option>
								{/each}
							</select>
							<button
								type="button"
								class={small}
								aria-label={m.editor_printing({ name })}
								disabled={!row.card}
								onclick={() => (picking = row)}>⧉</button
							>
							<button
								type="button"
								class={small}
								aria-label={m.editor_remove({ name })}
								onclick={() => editor.setQuantity(row.board, row.oracleId, 0)}>×</button
							>
						</span>
					{/snippet}
				</DeckList>
			{:else}
				<p class="text-text-2">{m.editor_empty()}</p>
			{/if}

			<section class="mt-10" aria-label={m.deck_stats()}>
				<DeckStats stats={editor.stats} legality={editor.legality} format={editor.fields.format} />
			</section>

			<details class="mt-10">
				<summary class="cursor-pointer font-semibold">{m.editor_replace_heading()}</summary>
				<p class="mt-2 text-sm text-text-2">{m.editor_replace_help()}</p>
				<textarea
					class="{input} mt-2 font-mono text-sm"
					rows="8"
					spellcheck="false"
					bind:value={replaceText}></textarea>
				<button
					type="button"
					class="mt-2 rounded border border-border bg-surface px-3 py-1.5 text-sm hover:border-accent hover:text-accent"
					onclick={replace}>{m.import_replace()}</button
				>
			</details>

			<button
				type="button"
				class="mt-10 rounded border border-danger/60 px-3 py-1.5 text-sm text-danger hover:bg-danger/10"
				onclick={remove}>{m.editor_delete()}</button
			>
		</div>

		<!-- Su telefono la ricerca sta sopra la lista: si aggiungono carte senza scorrere tutto il deck. -->
		<aside class="order-first lg:sticky lg:top-4 lg:order-none lg:self-start">
			<EditorSearch
				nlEnabled={page.data.nlEnabled}
				{identity}
				onadd={(card, board) => editor.add(card, board)}
			/>
		</aside>
	</div>

	{#if picking}
		<PrintingPicker
			oracleId={picking.oracleId}
			name={picking.card?.name ?? picking.cardName}
			current={picking.printingId}
			onchoose={(id) => picking && editor.setPrinting(picking.board, picking.oracleId, id)}
			onclose={() => (picking = null)}
		/>
	{/if}
{/if}
