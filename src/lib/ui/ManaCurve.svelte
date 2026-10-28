<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import { CURVE_MAX, type DeckStats } from '#lib/deck/stats.ts';

	/** Curva di mana (fase 4 §6.5): barre impilate, permanenti sotto e magie sopra. */
	let { curve }: { curve: DeckStats['curve'] } = $props();

	const max = $derived(Math.max(1, ...curve.map((c) => c.permanents + c.spells)));
	const label = (i: number) => (i === CURVE_MAX ? `${CURVE_MAX}+` : String(i));
</script>

<figure>
	<figcaption class="text-sm font-semibold">{m.deck_curve()}</figcaption>
	<div class="mt-2 flex h-28 items-end gap-1.5" role="list">
		{#each curve as column, i (i)}
			{@const count = column.permanents + column.spells}
			<div
				class="flex h-full flex-1 flex-col items-center justify-end gap-1"
				role="listitem"
				aria-label={m.deck_curve_bar({ cmc: label(i), count })}
			>
				<span class="text-xs text-text-2" aria-hidden="true">{count || ''}</span>
				<div class="flex w-full flex-col justify-end" style:height="{(count / max) * 80}%">
					<div
						class="w-full rounded-t-sm bg-accent/50"
						style:height="{count ? (column.spells / count) * 100 : 0}%"
					></div>
					<div
						class="w-full bg-accent"
						class:rounded-t-sm={!column.spells}
						style:height="{count ? (column.permanents / count) * 100 : 0}%"
					></div>
				</div>
				<span class="text-xs text-text-2" aria-hidden="true">{label(i)}</span>
			</div>
		{/each}
	</div>
	<p class="mt-2 flex gap-3 text-xs text-text-2">
		<span class="inline-flex items-center gap-1"
			><span class="size-2.5 rounded-sm bg-accent"></span>{m.deck_curve_permanents()}</span
		>
		<span class="inline-flex items-center gap-1"
			><span class="size-2.5 rounded-sm bg-accent/50"></span>{m.deck_curve_spells()}</span
		>
	</p>
</figure>
