<script lang="ts">
	import { resolve } from '$app/paths';
	import { CONDITIONS, type Condition, type Finish } from '#lib/collection/types.ts';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { rowPrice, type ScanRow } from '#lib/scan/rows.ts';
	import type { Candidate, ScanResult } from '#lib/scan/types.ts';

	/**
	 * One row of the burst (spec fase 10 parte H §3): thumbnail, name, set and number, language, foil,
	 * copies, condition, price and the state in words. Uncertain rows offer their printings, unrecognized
	 * ones a search by name.
	 */
	let {
		row,
		number,
		canRetry,
		onchoose,
		onresult,
		onfinish,
		onquantity,
		oncondition,
		onretry,
		onremove,
		onprintings
	}: {
		row: ScanRow;
		/** Its place in the order of the shots, for the name of a row still unread. */
		number: number;
		canRetry: boolean;
		onchoose: (candidate: Candidate) => void;
		onresult: (result: ScanResult) => void;
		onfinish: (finish: Finish) => void;
		onquantity: (quantity: number) => void;
		oncondition: (condition: Condition) => void;
		onretry: () => void;
		onremove: () => void;
		onprintings: () => void;
	} = $props();

	const conditionLabel: Record<Condition, () => string> = {
		M: m.condition_M,
		NM: m.condition_NM,
		SP: m.condition_SP,
		MP: m.condition_MP,
		PL: m.condition_PL,
		PO: m.condition_PO
	};
	const money = $derived(
		new Intl.NumberFormat(getLocale(), { style: 'currency', currency: 'EUR' })
	);
	const price = $derived(rowPrice(row));
	const c = $derived(row.candidate);
	const label = (x: Candidate) => `${x.set.toUpperCase()} ${x.cn} · ${x.lang.toUpperCase()}`;
	const errorText: Record<NonNullable<ScanRow['error']>, () => string> = {
		budget: m.scan_error_budget,
		limited: m.scan_error_limited,
		disabled: m.scan_disabled,
		loading: m.scan_error_loading,
		invalid: m.scan_error_invalid,
		'too-large': m.scan_error_too_large,
		error: m.scan_state_error
	};
	const stateText = $derived(
		row.state === 'reading'
			? m.scan_state_reading()
			: row.state === 'recognized'
				? m.scan_state_recognized()
				: row.state === 'uncertain'
					? m.scan_state_uncertain()
					: row.state === 'unrecognized'
						? m.scan_state_unrecognized()
						: row.state === 'lost'
							? m.scan_state_lost()
							: m.scan_state_error()
	);
	const tone = $derived(
		row.state === 'recognized'
			? 'text-text'
			: row.state === 'reading'
				? 'text-text-2'
				: row.state === 'uncertain' || row.state === 'unrecognized'
					? 'text-accent'
					: 'text-danger'
	);
	const foilToggle = $derived(
		c &&
			c.finishes.includes('nonfoil') &&
			(c.finishes.includes('foil') || c.finishes.includes('etched'))
	);

	let search = $state('');
	let suggestions: string[] = $state([]);
	let searching = $state(false);
	let notFound = $state(false);
	$effect(() => {
		if (row.state === 'unrecognized' && search === '' && row.readName) search = row.readName;
	});
	let suggestTimer: ReturnType<typeof setTimeout> | undefined;
	function suggest() {
		clearTimeout(suggestTimer);
		const q = search.trim();
		if (q.length < 2) return;
		suggestTimer = setTimeout(async () => {
			const res = await fetch(`${resolve('/api/autocomplete')}?q=${encodeURIComponent(q)}`).catch(
				() => null
			);
			if (res?.ok) suggestions = ((await res.json()) as { name: string }[]).map((s) => s.name);
		}, 200);
	}
	async function lookup(event: SubmitEvent) {
		event.preventDefault();
		const name = search.trim();
		if (!name) return;
		searching = true;
		notFound = false;
		try {
			const res = await fetch(
				`${resolve('/api/me/scan/lookup')}?name=${encodeURIComponent(name)}&lang=${encodeURIComponent(row.lang)}`
			);
			if (!res.ok) throw new Error(String(res.status));
			const result = (await res.json()) as ScanResult;
			notFound = result.status === 'unrecognized';
			onresult(result.status === 'unrecognized' ? { ...result, name } : result);
		} catch {
			notFound = true;
		} finally {
			searching = false;
		}
	}

	const small =
		'rounded border border-border px-2 py-1 text-xs text-text-2 hover:border-accent hover:text-accent';
	const field = 'rounded border border-border bg-bg px-2 py-1 text-sm';
</script>

<li class="flex gap-3 py-3" data-testid="scan-row" data-state={row.state}>
	{#if c?.image}
		<img
			src={c.image}
			alt=""
			width="73"
			height="102"
			loading="lazy"
			class="h-[102px] w-[73px] shrink-0 rounded-[4.5%] bg-surface"
		/>
	{:else}
		<span
			class="h-[102px] w-[73px] shrink-0 rounded-[4.5%] border border-dashed border-border bg-surface"
		></span>
	{/if}
	<div class="min-w-0 flex-1">
		<div class="flex flex-wrap items-baseline gap-x-2">
			<p class="font-medium" data-testid="scan-row-name">
				{c?.name ?? row.candidates[0]?.name ?? row.readName ?? m.scan_reading_name({ n: number })}
			</p>
			{#if c?.printedName}<p class="text-sm text-text-2">{c.printedName}</p>{/if}
			{#if c}<p class="text-xs text-text-2 tabular-nums">{label(c)}</p>{/if}
		</div>
		<p class="mt-0.5 text-sm font-medium {tone}" data-testid="scan-row-state">
			{stateText}{#if row.state === 'error' && row.error && row.error !== 'error'}
				— {errorText[row.error]()}{/if}
		</p>

		{#if row.state === 'recognized' && c}
			<div class="mt-2 flex flex-wrap items-center gap-3 text-sm">
				{#if foilToggle}
					<label class="flex items-center gap-1.5">
						<input
							type="checkbox"
							checked={row.finish !== 'nonfoil'}
							onchange={(e) =>
								onfinish(
									e.currentTarget.checked
										? c.finishes.includes('foil')
											? 'foil'
											: 'etched'
										: 'nonfoil'
								)}
						/>
						{m.finish_foil()}
					</label>
				{:else if row.finish !== 'nonfoil'}
					<span>{m.finish_foil()}</span>
				{/if}
				<label class="flex items-center gap-1.5">
					{m.scan_quantity()}
					<input
						type="number"
						min="1"
						max="9999"
						class="{field} w-16"
						value={row.quantity}
						onchange={(e) => onquantity(Number(e.currentTarget.value))}
					/>
				</label>
				<label class="flex items-center gap-1.5">
					<span class="sr-only sm:not-sr-only">{m.scan_condition()}</span>
					<select
						class={field}
						value={row.condition}
						aria-label={m.scan_condition()}
						onchange={(e) => oncondition(e.currentTarget.value as Condition)}
					>
						{#each CONDITIONS as condition (condition)}
							<option value={condition}>{conditionLabel[condition]()}</option>
						{/each}
					</select>
				</label>
				<span class="tabular-nums" data-testid="scan-row-price"
					>{price === null ? m.scan_price_none() : money.format(price * row.quantity)}</span
				>
			</div>
		{:else if row.state === 'uncertain'}
			<ul class="mt-2 flex flex-wrap gap-2">
				{#each row.candidates as candidate (candidate.printingId)}
					<li>
						<button
							type="button"
							class="flex items-center gap-2 rounded border border-border p-1 pr-2 text-left text-xs hover:border-accent"
							aria-label={m.scan_choose({
								set: candidate.set.toUpperCase(),
								cn: candidate.cn,
								lang: candidate.lang.toUpperCase()
							})}
							data-testid="scan-candidate"
							onclick={() => onchoose(candidate)}
						>
							{#if candidate.image}
								<img
									src={candidate.image}
									alt=""
									width="37"
									height="51"
									loading="lazy"
									class="rounded-[4.5%]"
								/>
							{/if}
							<span
								>{candidate.name}<br /><span class="text-text-2 tabular-nums"
									>{label(candidate)}</span
								></span
							>
						</button>
					</li>
				{/each}
			</ul>
		{:else if row.state === 'unrecognized'}
			<form class="mt-2 flex flex-wrap items-center gap-2" onsubmit={lookup}>
				<label class="sr-only" for="scan-search-{row.id}">{m.scan_search_label()}</label>
				<input
					id="scan-search-{row.id}"
					class="{field} min-w-0 flex-1"
					placeholder={m.scan_search_label()}
					list="scan-suggest-{row.id}"
					autocomplete="off"
					bind:value={search}
					oninput={suggest}
				/>
				<datalist id="scan-suggest-{row.id}">
					{#each suggestions as name (name)}<option value={name}></option>{/each}
				</datalist>
				<button type="submit" class={small} disabled={searching}>{m.scan_search_button()}</button>
			</form>
			{#if notFound}<p class="mt-1 text-xs text-text-2" role="status">
					{m.scan_search_none()}
				</p>{/if}
		{/if}

		<div class="mt-2 flex flex-wrap gap-2">
			{#if row.state === 'error' && canRetry}
				<button type="button" class={small} onclick={onretry}>{m.scan_retry()}</button>
			{/if}
			{#if row.state === 'recognized' || row.state === 'uncertain'}
				<button type="button" class={small} onclick={onprintings}>{m.scan_other_printing()}</button>
			{/if}
			{#if row.state !== 'reading'}
				<button type="button" class={small} onclick={onremove}>{m.scan_remove()}</button>
			{/if}
		</div>
	</div>
</li>
