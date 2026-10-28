<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { formatName } from '#lib/deck/format-names.ts';
	import type { LegalityResult } from '#lib/deck/legality.ts';
	import type { DeckStats } from '#lib/deck/stats.ts';
	import { CARD_TYPES, MANA_COLORS } from '#lib/deck/types.ts';
	import { legalityMessage } from './legality-message.ts';
	import ManaCost from './ManaCost.svelte';
	import ManaCurve from './ManaCurve.svelte';

	/** Statistiche e legalità di un deck (fase 4 §6.5): le stesse nella vista e nell'editor. */
	let {
		stats,
		legality,
		format
	}: { stats: DeckStats; legality: LegalityResult; format: string | null } = $props();

	const TYPE_LABELS = {
		creature: m.type_creature,
		planeswalker: m.type_planeswalker,
		battle: m.type_battle,
		artifact: m.type_artifact,
		enchantment: m.type_enchantment,
		instant: m.type_instant,
		sorcery: m.type_sorcery,
		land: m.type_land
	};
	const euro = $derived(new Intl.NumberFormat(getLocale(), { style: 'currency', currency: 'EUR' }));
	const colors = $derived(MANA_COLORS.filter((c) => stats.pips[c] > 0 || stats.landSources[c] > 0));
	const types = $derived(CARD_TYPES.filter((t) => stats.types[t] > 0));
</script>

<div class="grid gap-6 sm:grid-cols-2">
	{#if format}
		<section class="sm:col-span-2" aria-labelledby="legality-heading">
			<h3 id="legality-heading" class="text-sm font-semibold">{m.deck_legality()}</h3>
			<p class="mt-1 flex items-center gap-2">
				<span
					class="rounded border px-2 py-0.5 text-sm {legality.legal
						? 'border-[#4f7a3a] text-[#a8d08d]'
						: 'border-[#a24848] text-[#ff8a80]'}"
				>
					{legality.legal
						? m.deck_legal_in({ format: formatName(format) })
						: m.deck_not_legal_in({ format: formatName(format) })}
				</span>
			</p>
			{#if legality.problems.length}
				<ul class="mt-2 list-disc pl-5 text-sm text-text-2">
					{#each legality.problems as problem, i (i)}
						<li>{legalityMessage(problem)}</li>
					{/each}
				</ul>
			{/if}
			<p class="mt-1 text-xs text-text-2">
				{legality.rulesKnown
					? m.deck_legality_note()
					: m.deck_rules_unknown({ format: formatName(format) })}
			</p>
		</section>
	{/if}

	<ManaCurve curve={stats.curve} />

	<section aria-labelledby="colors-heading">
		<h3 id="colors-heading" class="text-sm font-semibold">{m.deck_colors()}</h3>
		{#if colors.length}
			<table class="mt-2 text-sm">
				<thead class="sr-only">
					<tr><th></th><th>{m.deck_pips()}</th><th>{m.deck_land_sources()}</th></tr>
				</thead>
				<tbody>
					{#each colors as color (color)}
						<tr>
							<td class="pr-3"><ManaCost cost={`{${color}}`} /></td>
							<td class="pr-4 tabular-nums" title={m.deck_pips()}>{stats.pips[color]}</td>
							<td class="text-text-2 tabular-nums" title={m.deck_land_sources()}
								>{stats.landSources[color]}</td
							>
						</tr>
					{/each}
				</tbody>
			</table>
			<p class="mt-1 text-xs text-text-2">{m.deck_pips()} · {m.deck_land_sources()}</p>
		{/if}
		{#if stats.identity}
			<p class="mt-2 text-sm">
				{m.deck_identity()}:
				<ManaCost cost={[...stats.identity].map((c) => `{${c}}`).join('')} />
			</p>
		{/if}
	</section>

	<section aria-labelledby="types-heading">
		<h3 id="types-heading" class="text-sm font-semibold">{m.deck_types()}</h3>
		<ul class="mt-2 text-sm">
			{#each types as type (type)}
				<li class="flex justify-between gap-4">
					<span>{TYPE_LABELS[type]()}</span><span class="tabular-nums">{stats.types[type]}</span>
				</li>
			{/each}
		</ul>
	</section>

	<section aria-labelledby="price-heading">
		<h3 id="price-heading" class="text-sm font-semibold">{m.deck_price()}</h3>
		<dl class="mt-2 grid grid-cols-[auto_auto] justify-start gap-x-4 text-sm">
			<dt>Cardmarket</dt>
			<dd class="tabular-nums">{euro.format(stats.price.cm)}</dd>
			<dt>CardTrader</dt>
			<dd class="tabular-nums">{euro.format(stats.price.ct)}</dd>
		</dl>
		{#if stats.price.missingCm || stats.price.missingCt}
			<p class="mt-1 text-xs text-text-2">
				{m.deck_price_missing({ count: Math.max(stats.price.missingCm, stats.price.missingCt) })}
			</p>
		{/if}
		{#if stats.unknown}
			<p class="mt-1 text-xs text-text-2">{m.deck_unknown_cards({ count: stats.unknown })}</p>
		{/if}
	</section>
</div>
