<script lang="ts">
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { localized } from './localized.ts';
	import { cardPath } from './results.ts';
	import { useToasts } from './toast.svelte.ts';

	/**
	 * «Desidero» in the card page (spec fase 10 §8): any printing or this one, plain or foil (only the
	 * finishes that exist), and the optional thresholds. A card already in the list says so; choosing
	 * the same printing and finish changes that row.
	 */
	type Wish = {
		id: number;
		printingId: string | null;
		/** Set and number of the row's printing (null: any printing). */
		printing: { set: string; cn: string; lang: string } | null;
		foil: boolean;
		belowCents: number | null;
		dropPercent: number | null;
	};
	type Finishes = { nonfoil: boolean; foil: boolean };
	let {
		oracleId,
		printingId,
		printing,
		finishes,
		initial
	}: {
		oracleId: string;
		printingId: string;
		/** The printing of this page. */
		printing: { set: string; cn: string; lang: string };
		finishes: { here: Finishes; any: Finishes };
		initial: Wish[];
	} = $props();

	const toasts = useToasts();
	// the state starts from the page data; then the box keeps it
	// svelte-ignore state_referenced_locally
	let rows = $state(initial.map((r) => ({ ...r })));
	let scope = $state<'any' | 'here'>('any');
	// svelte-ignore state_referenced_locally
	let foil = $state(!finishes.any.nonfoil && finishes.any.foil);
	let below = $state('');
	let drop = $state('');
	let busy = $state(false);

	const choices = $derived(scope === 'any' ? finishes.any : finishes.here);
	const target = $derived(scope === 'any' ? null : printingId);
	const existing = $derived(rows.find((r) => r.printingId === target && r.foil === foil));

	const money = $derived(
		new Intl.NumberFormat(getLocale(), { style: 'currency', currency: 'EUR' })
	);
	const decimal = (cents: number) =>
		(cents / 100).toFixed(2).replace('.', getLocale() === 'it' ? ',' : '.');
	const describe = (r: Wish) =>
		[
			// a row of another printing says which one: it is not «this printing» here
			r.printingId === null
				? m.wish_row_any()
				: r.printingId === printingId
					? m.wish_row_this()
					: r.printing
						? `${r.printing.set.toUpperCase()} ${r.printing.cn} · ${r.printing.lang.toUpperCase()}`
						: m.wish_row_other(),
			r.foil ? m.finish_foil() : m.finish_nonfoil(),
			...(r.belowCents !== null
				? [m.wish_below_value({ price: money.format(r.belowCents / 100) })]
				: []),
			...(r.dropPercent !== null ? [m.wish_drop_value({ percent: r.dropPercent })] : []),
			...(r.belowCents === null && r.dropPercent === null ? [m.wish_no_alert()] : [])
		].join(' · ');

	/** The form shows the thresholds of the row it would change. */
	function fill() {
		if (!choices[foil ? 'foil' : 'nonfoil']) foil = !foil;
		const row = rows.find((r) => r.printingId === target && r.foil === foil);
		below = row?.belowCents != null ? decimal(row.belowCents) : '';
		drop = row?.dropPercent != null ? String(row.dropPercent) : '';
	}

	// the thresholds of a row already in the list, from the start
	fill();

	/** «Modifica» on a row of this page: the form switches to it, with its thresholds. */
	function edit(row: Wish) {
		scope = row.printingId === null ? 'any' : 'here';
		foil = row.foil;
		fill();
	}

	async function save() {
		if (busy) return;
		busy = true;
		try {
			const res = await fetch(resolve('/api/me/wishlist'), {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ oracleId, printingId: target, foil, below, drop })
			});
			if (!res.ok) {
				const code = ((await res.json().catch(() => null)) as { error?: { code?: string } } | null)
					?.error?.code;
				toasts.show(
					code === 'limit'
						? m.wish_error_limit()
						: code === 'invalid'
							? m.wish_error_invalid()
							: m.wish_error(),
					{ kind: 'error' }
				);
				return;
			}
			const { id } = (await res.json()) as { id: number };
			const parse = (v: string) => (v.trim() === '' ? null : v.trim());
			const belowText = parse(below);
			const row: Wish = {
				id,
				printingId: target,
				printing: target === null ? null : printing,
				foil,
				belowCents:
					belowText === null ? null : Math.round(Number(belowText.replace(',', '.')) * 100),
				dropPercent: parse(drop) === null ? null : Number(drop)
			};
			rows = [...rows.filter((r) => r.id !== id), row];
			toasts.show(m.wish_saved());
		} finally {
			busy = false;
		}
	}

	async function remove(row: Wish) {
		if (busy) return;
		busy = true;
		try {
			const res = await fetch(resolve('/api/me/wishlist/[id]', { id: String(row.id) }), {
				method: 'DELETE'
			});
			if (!res.ok) {
				toasts.show(m.wish_error(), { kind: 'error' });
				return;
			}
			rows = rows.filter((r) => r.id !== row.id);
			fill();
		} finally {
			busy = false;
		}
	}

	const input = 'w-24 rounded border border-border bg-bg px-2 py-1 text-sm';
	const select = 'rounded border border-border bg-bg px-2 py-1 text-sm';
	const label = 'flex flex-col gap-1 text-xs text-text-2';
</script>

<section
	class="rounded-lg border border-border p-4"
	aria-labelledby="wish-box-heading"
	aria-busy={busy}
>
	<h2 id="wish-box-heading" class="font-semibold">{m.wish_heading()}</h2>
	{#if rows.length > 0}
		<p class="mt-1 text-sm">{m.wish_in_list()}</p>
		<ul class="mt-1 flex flex-col gap-1 text-sm">
			{#each rows as row (row.id)}
				<li class="flex flex-wrap items-center gap-2">
					<span>{describe(row)}</span>
					{#if row.printingId === null || row.printingId === printingId}
						<button
							type="button"
							class="text-xs text-text-2 underline hover:text-accent"
							aria-label={m.wish_edit_label({ what: describe(row) })}
							onclick={() => edit(row)}>{m.wish_edit()}</button
						>
					{:else if row.printing}
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() in localized -->
						<a
							class="text-xs text-text-2 underline hover:text-accent"
							aria-label={m.wish_edit_label({ what: describe(row) })}
							href={resolve(localized(cardPath(row.printing)))}>{m.wish_edit()}</a
						>
					{/if}
					<button
						type="button"
						class="text-xs text-text-2 underline hover:text-accent"
						aria-label={m.wish_remove_label({ what: describe(row) })}
						onclick={() => remove(row)}>{m.wish_remove()}</button
					>
				</li>
			{/each}
		</ul>
		<a
			class="mt-1 inline-block text-xs text-text-2 hover:text-accent"
			href={resolve(localized('/wishlist'))}>{m.wish_open_list()}</a
		>
	{/if}
	<form
		class="mt-3 flex flex-wrap items-end gap-2"
		onsubmit={(e) => {
			e.preventDefault();
			void save();
		}}
	>
		<fieldset class="flex flex-col gap-1 text-xs text-text-2">
			<legend class="mb-1">{m.wish_scope()}</legend>
			<div class="flex gap-3 text-sm text-text" role="radiogroup" aria-label={m.wish_scope()}>
				{#each [['any', m.wish_any()], ['here', m.wish_this()]] as [value, text] (value)}
					<label class="flex items-center gap-1.5">
						<input
							type="radio"
							name="wish-scope"
							{value}
							checked={scope === value}
							onchange={() => {
								scope = value as 'any' | 'here';
								fill();
							}}
						/>
						{text}
					</label>
				{/each}
			</div>
		</fieldset>
		<label class={label}>
			{m.wish_finish()}
			<select
				class={select}
				value={foil ? 'foil' : 'nonfoil'}
				onchange={(e) => {
					foil = e.currentTarget.value === 'foil';
					fill();
				}}
			>
				{#if choices.nonfoil}<option value="nonfoil">{m.finish_nonfoil()}</option>{/if}
				{#if choices.foil}<option value="foil">{m.finish_foil()}</option>{/if}
			</select>
		</label>
		<label class={label}>
			{m.wish_below()}
			<input class={input} inputmode="decimal" autocomplete="off" bind:value={below} />
		</label>
		<label class={label}>
			{m.wish_drop()}
			<input class={input} inputmode="numeric" autocomplete="off" bind:value={drop} />
		</label>
		<button
			class="rounded border border-accent px-3 py-1 text-sm font-medium text-accent hover:bg-bg disabled:opacity-50"
			disabled={busy || !(choices.nonfoil || choices.foil)}
			>{existing ? m.wish_save() : m.wish_add()}</button
		>
	</form>
	<p class="mt-2 text-xs text-text-2">{m.wish_hint()}</p>
</section>
