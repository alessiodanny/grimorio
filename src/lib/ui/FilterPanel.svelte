<script lang="ts">
	import { onMount } from 'svelte';
	import * as m from '#lib/paraglide/messages.js';
	import { parse } from '#lib/query/parser.ts';
	import {
		applyFilters,
		readFilters,
		FILTER_FORMATS,
		FILTER_IS,
		FILTER_MV_OPS,
		FILTER_ORDERS,
		FILTER_RARITIES,
		FILTER_TYPES,
		type FilterState
	} from './filters.ts';

	/** `value` è la query; `onchange` riceve la query con i termini dei filtri riscritti. */
	let { value, onchange }: { value: string; onchange: (q: string) => void } = $props();

	const STORAGE_KEY = 'tapped.filters';

	const typeLabels: Record<string, () => string> = {
		artifact: m.filters_type_artifact,
		creature: m.filters_type_creature,
		enchantment: m.filters_type_enchantment,
		instant: m.filters_type_instant,
		land: m.filters_type_land,
		planeswalker: m.filters_type_planeswalker,
		sorcery: m.filters_type_sorcery,
		battle: m.filters_type_battle,
		legendary: m.filters_type_legendary
	};

	const rarityLabels: Record<string, () => string> = {
		common: m.rarity_common,
		uncommon: m.rarity_uncommon,
		rare: m.rarity_rare,
		mythic: m.rarity_mythic,
		special: m.rarity_special,
		bonus: m.rarity_bonus
	};

	const formatLabels: Record<string, () => string> = {
		standard: m.filters_format_standard,
		pioneer: m.filters_format_pioneer,
		modern: m.filters_format_modern,
		legacy: m.filters_format_legacy,
		vintage: m.filters_format_vintage,
		commander: m.filters_format_commander,
		pauper: m.filters_format_pauper,
		brawl: m.filters_format_brawl,
		historic: m.filters_format_historic,
		timeless: m.filters_format_timeless,
		alchemy: m.filters_format_alchemy,
		explorer: m.filters_format_explorer,
		penny: m.filters_format_penny,
		oathbreaker: m.filters_format_oathbreaker,
		duel: m.filters_format_duel,
		premodern: m.filters_format_premodern,
		oldschool: m.filters_format_oldschool,
		predh: m.filters_format_predh,
		standardbrawl: m.filters_format_standardbrawl,
		paupercommander: m.filters_format_paupercommander,
		future: m.filters_format_future,
		gladiator: m.filters_format_gladiator
	};

	const isLabels: Record<string, () => string> = {
		commander: m.filters_is_commander,
		reserved: m.filters_is_reserved,
		dfc: m.filters_is_dfc,
		mdfc: m.filters_is_mdfc,
		split: m.filters_is_split,
		adventure: m.filters_is_adventure,
		permanent: m.filters_is_permanent,
		spell: m.filters_is_spell,
		vanilla: m.filters_is_vanilla
	};

	const orderLabels: Record<string, () => string> = {
		name: m.filters_order_name,
		mv: m.filters_order_mv,
		released: m.filters_order_released,
		edhrec: m.filters_order_edhrec,
		rarity: m.filters_order_rarity,
		color: m.filters_order_color,
		power: m.filters_order_power,
		toughness: m.filters_order_toughness,
		set: m.filters_order_set,
		eur: m.filters_order_eur,
		usd: m.filters_order_usd,
		cm: m.filters_order_cm,
		ct: m.filters_order_ct
	};

	const mvOpLabels: Record<(typeof FILTER_MV_OPS)[number], () => string> = {
		'=': m.filters_mv_eq,
		'<=': m.filters_mv_le,
		'>=': m.filters_mv_ge
	};

	const uid = $props.id();
	const panelId = `${uid}-panel`;

	let open = $state(false);
	/** L'operatore scelto prima di scrivere il numero: nella query c'è solo con un valore. */
	let pendingOp = $state<(typeof FILTER_MV_OPS)[number]>('=');

	const invalid = $derived(!parse(value).ok);
	const current = $derived(readFilters(value));
	const mvOp = $derived(current.mvOp ?? pendingOp);

	// Aperto o chiuso si ricorda per chi guarda (dopo il mount: in SSR il pannello è chiuso).
	onMount(() => {
		try {
			open = localStorage.getItem(STORAGE_KEY) === 'open';
		} catch {
			// localStorage non disponibile (navigazione privata, dati bloccati): resta chiuso.
		}
	});

	function toggleOpen() {
		open = !open;
		try {
			localStorage.setItem(STORAGE_KEY, open ? 'open' : 'closed');
		} catch {
			// Niente `localStorage`: la scelta vale solo per questa pagina.
		}
	}

	function update(patch: Partial<FilterState>) {
		onchange(applyFilters(value, { ...current, ...patch }));
	}

	/** Aggiunge o toglie `item` tenendo l'ordine dell'elenco offerto. */
	function toggled(current: string[], offered: readonly string[], item: string): string[] {
		return offered.filter((entry) =>
			entry === item ? !current.includes(entry) : current.includes(entry)
		);
	}

	function setMv(event: Event & { currentTarget: HTMLInputElement }) {
		const text = event.currentTarget.value.trim();
		if (text === '') return update({ mv: null, mvOp: null });
		const number = Math.floor(Number(text));
		if (!Number.isFinite(number)) return;
		update({ mv: Math.min(999, Math.max(0, number)), mvOp });
	}

	function setMvOp(event: Event & { currentTarget: HTMLSelectElement }) {
		const op = FILTER_MV_OPS.find((candidate) => candidate === event.currentTarget.value);
		if (!op) return;
		pendingOp = op;
		if (current.mv !== null) update({ mvOp: op });
	}

	function setOrder(event: Event & { currentTarget: HTMLSelectElement }) {
		const order = event.currentTarget.value || null;
		update({ order, dir: order ? current.dir : null });
	}

	function setDir(event: Event & { currentTarget: HTMLSelectElement }) {
		const dir = event.currentTarget.value;
		update({ dir: dir === 'asc' || dir === 'desc' ? dir : null });
	}

	const legend = 'mb-1.5 text-sm text-text-2 uppercase';
	const chip =
		'inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-2 py-1 text-sm has-checked:border-accent has-focus-visible:outline-2 has-focus-visible:outline-accent';
	const control =
		'rounded-md border border-border bg-surface px-2 py-1 text-sm focus-visible:outline-2 focus-visible:outline-accent';
</script>

<div class="w-full">
	<div class="flex justify-center">
		<button
			type="button"
			class="inline-flex items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
			aria-expanded={open}
			aria-controls={panelId}
			onclick={toggleOpen}
		>
			<svg
				viewBox="0 0 16 16"
				class="size-3 transition-transform {open ? 'rotate-180' : ''}"
				aria-hidden="true"
			>
				<path d="M2 5l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" />
			</svg>
			{m.filters_toggle()}
		</button>
	</div>

	{#if open}
		<div
			id={panelId}
			role="group"
			aria-label={m.filters_panel()}
			class="mt-3 rounded-lg border border-border p-4"
		>
			{#if invalid}
				<p role="status" class="mb-3 text-sm text-text-2">{m.filters_disabled()}</p>
			{:else}
				<p class="mb-3 text-sm text-text-2">{m.filters_hint()}</p>
			{/if}
			<fieldset disabled={invalid} class="grid min-w-0 gap-4 disabled:opacity-50 md:grid-cols-2">
				<legend class="sr-only">{m.filters_panel()}</legend>

				<fieldset class="min-w-0 md:col-span-2">
					<legend class={legend}>{m.filters_types()}</legend>
					<div class="flex flex-wrap gap-2">
						{#each FILTER_TYPES as type (type)}
							<label class={chip}>
								<input
									type="checkbox"
									class="accent-accent"
									checked={current.types.includes(type)}
									onchange={() => update({ types: toggled(current.types, FILTER_TYPES, type) })}
								/>
								{typeLabels[type]()}
							</label>
						{/each}
					</div>
				</fieldset>

				<fieldset class="min-w-0">
					<legend class={legend}>{m.filters_mv()}</legend>
					<div class="flex flex-wrap items-center gap-2">
						<label>
							<span class="sr-only">{m.filters_mv_op()}</span>
							<select class={control} value={mvOp} onchange={setMvOp}>
								{#each FILTER_MV_OPS as op (op)}
									<option value={op}>{mvOpLabels[op]()}</option>
								{/each}
							</select>
						</label>
						<label>
							<span class="sr-only">{m.filters_mv_value()}</span>
							<input
								type="number"
								min="0"
								max="999"
								step="1"
								inputmode="numeric"
								class="{control} w-20"
								value={current.mv ?? ''}
								onchange={setMv}
							/>
						</label>
					</div>
				</fieldset>

				<fieldset class="min-w-0">
					<legend class={legend}>{m.filters_format()}</legend>
					<label>
						<span class="sr-only">{m.filters_format()}</span>
						<select
							class={control}
							value={current.format ?? ''}
							onchange={(event) => update({ format: event.currentTarget.value || null })}
						>
							<option value="">{m.filters_format_any()}</option>
							{#each FILTER_FORMATS as format (format)}
								<option value={format}>{formatLabels[format]()}</option>
							{/each}
						</select>
					</label>
				</fieldset>

				<fieldset class="min-w-0 md:col-span-2">
					<legend class={legend}>{m.filters_rarity()}</legend>
					<div class="flex flex-wrap gap-2">
						{#each FILTER_RARITIES as rarity (rarity)}
							<label class={chip}>
								<input
									type="checkbox"
									class="accent-accent"
									checked={current.rarity.includes(rarity)}
									onchange={() =>
										update({ rarity: toggled(current.rarity, FILTER_RARITIES, rarity) })}
								/>
								{rarityLabels[rarity]()}
							</label>
						{/each}
					</div>
				</fieldset>

				<fieldset class="min-w-0 md:col-span-2">
					<legend class={legend}>{m.filters_is()}</legend>
					<div class="flex flex-wrap gap-2">
						{#each FILTER_IS as property (property)}
							<label class={chip}>
								<input
									type="checkbox"
									class="accent-accent"
									checked={current.is.includes(property)}
									onchange={() => update({ is: toggled(current.is, FILTER_IS, property) })}
								/>
								{isLabels[property]()}
							</label>
						{/each}
					</div>
				</fieldset>

				<fieldset class="min-w-0 md:col-span-2">
					<legend class={legend}>{m.filters_order()}</legend>
					<div class="flex flex-wrap items-center gap-2">
						<label>
							<span class="sr-only">{m.filters_order()}</span>
							<select class={control} value={current.order ?? ''} onchange={setOrder}>
								<option value="">{m.filters_order_none()}</option>
								{#each FILTER_ORDERS as order (order)}
									<option value={order}>{orderLabels[order]()}</option>
								{/each}
							</select>
						</label>
						<label>
							<span class="sr-only">{m.filters_dir()}</span>
							<select
								class={control}
								value={current.dir ?? ''}
								disabled={!current.order}
								onchange={setDir}
							>
								<option value="">{m.filters_order_none()}</option>
								<option value="asc">{m.filters_dir_asc()}</option>
								<option value="desc">{m.filters_dir_desc()}</option>
							</select>
						</label>
					</div>
				</fieldset>
			</fieldset>
		</div>
	{/if}
</div>
