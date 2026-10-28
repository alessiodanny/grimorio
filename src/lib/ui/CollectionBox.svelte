<script lang="ts">
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { CONDITIONS, type Condition, type Finish } from '#lib/collection/types.ts';
	import { useToasts } from './toast.svelte.ts';

	/**
	 * "Nella collezione" nella scheda carta (fase 4 §7.1): le copie di questa stampa per finitura, lingua e
	 * condizione, con +/−, e un modulo per aggiungerne con finitura, lingua della pagina e Near Mint già scelti.
	 */
	let {
		oracleId,
		name,
		printingId,
		finishes,
		lang,
		initial,
		otherCopies
	}: {
		oracleId: string;
		name: string;
		printingId: string;
		finishes: readonly Finish[];
		lang: string;
		initial: Array<{ finish: Finish; lang: string; condition: Condition; quantity: number }>;
		otherCopies: number;
	} = $props();

	const toasts = useToasts();
	// lo stato parte dai dati della pagina; poi lo tiene il riquadro
	// svelte-ignore state_referenced_locally
	let rows = $state(initial.map((r) => ({ ...r })));
	// svelte-ignore state_referenced_locally
	let finish: Finish = $state(finishes[0] ?? 'nonfoil');
	// svelte-ignore state_referenced_locally
	let language = $state(lang);
	let condition: Condition = $state('NM');
	let busy = $state(false);

	const FINISH = { nonfoil: m.finish_nonfoil, foil: m.finish_foil, etched: m.finish_etched };
	const CONDITION: Record<Condition, () => string> = {
		M: m.condition_M,
		NM: m.condition_NM,
		SP: m.condition_SP,
		MP: m.condition_MP,
		PL: m.condition_PL,
		PO: m.condition_PO
	};
	const LANGS = ['en', 'it', 'fr', 'de', 'es', 'pt', 'ja', 'ko', 'ru', 'zhs', 'zht'];

	async function save(
		row: { finish: Finish; lang: string; condition: Condition },
		quantity: number,
		add = false
	) {
		if (busy) return;
		busy = true;
		try {
			const res = await fetch(resolve('/api/me/collection/items'), {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ oracleId, printingId, ...row, quantity, add })
			});
			if (!res.ok) {
				toasts.show(m.editor_error_generic(), { kind: 'error' });
				return;
			}
			const { item } = (await res.json()) as { item: { quantity: number } };
			const same = (r: (typeof rows)[number]) =>
				r.finish === row.finish && r.lang === row.lang && r.condition === row.condition;
			const others = rows.filter((r) => !same(r));
			rows = item.quantity > 0 ? [...others, { ...row, quantity: item.quantity }] : others;
		} finally {
			busy = false;
		}
	}

	const small =
		'flex size-6 items-center justify-center rounded border border-border text-text-2 hover:border-accent hover:text-accent';
	const select = 'rounded border border-border bg-bg px-2 py-1 text-sm';
</script>

<section
	class="rounded-lg border border-border p-4"
	aria-labelledby="collection-box-heading"
	aria-busy={busy}
>
	<h2 id="collection-box-heading" class="font-semibold">{m.collection_box_title()}</h2>
	{#if rows.length === 0}
		<p class="mt-1 text-sm text-text-2">{m.collection_box_none()}</p>
	{:else}
		<ul class="mt-2 flex flex-col gap-1 text-sm">
			{#each rows as row (row.finish + row.lang + row.condition)}
				<li class="flex items-center gap-2">
					<button
						type="button"
						class={small}
						aria-label={m.collection_less({ name })}
						onclick={() => save(row, row.quantity - 1)}>−</button
					>
					<span class="w-6 text-center tabular-nums">{row.quantity}</span>
					<button
						type="button"
						class={small}
						aria-label={m.collection_more({ name })}
						onclick={() => save(row, row.quantity + 1)}>+</button
					>
					<span
						>{FINISH[row.finish]()} · <span class="uppercase">{row.lang}</span> ·
						<span title={CONDITION[row.condition]()}>{row.condition}</span></span
					>
				</li>
			{/each}
		</ul>
	{/if}
	{#if otherCopies > 0}
		<p class="mt-2 text-xs text-text-2">{m.collection_box_other({ count: otherCopies })}</p>
	{/if}
	<form
		class="mt-3 flex flex-wrap items-end gap-2"
		onsubmit={(e) => {
			e.preventDefault();
			void save({ finish, lang: language, condition }, 1, true);
		}}
	>
		<label class="flex flex-col gap-1 text-xs text-text-2">
			{m.collection_box_finish()}
			<select class={select} bind:value={finish}>
				{#each finishes as f (f)}<option value={f}>{FINISH[f]()}</option>{/each}
			</select>
		</label>
		<label class="flex flex-col gap-1 text-xs text-text-2">
			{m.collection_box_lang()}
			<select class={select} bind:value={language}>
				{#each LANGS.includes(lang) ? LANGS : [lang, ...LANGS] as code (code)}
					<option value={code}>{code.toUpperCase()}</option>
				{/each}
			</select>
		</label>
		<label class="flex flex-col gap-1 text-xs text-text-2">
			{m.collection_box_condition()}
			<select class={select} bind:value={condition}>
				{#each CONDITIONS as c (c)}<option value={c}>{CONDITION[c]()}</option>{/each}
			</select>
		</label>
		<button
			class="rounded border border-border bg-surface px-3 py-1.5 text-sm font-medium hover:border-accent hover:text-accent"
			disabled={busy}>+ {m.collection_box_add()}</button
		>
	</form>
</section>
