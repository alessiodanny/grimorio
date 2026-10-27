<script lang="ts">
	import { asset } from '$app/paths';
	import type { AssetPath } from '$app/types';
	import { parseManaCost } from './mana.ts';

	/** Costo di mana come arriva dall'indice, per esempio `{2}{R}` o `{1}{W} // {2}{U}`. */
	let { cost }: { cost: string | null | undefined } = $props();

	const symbols = $derived(parseManaCost(cost));
</script>

{#if symbols.length > 0}
	<span role="img" aria-label={cost} class="inline-flex items-center gap-0.5 align-middle">
		{#each symbols as symbol, i (i)}
			{#if symbol.kind === 'sep'}
				<span aria-hidden="true" class="px-0.5 text-text-2">//</span>
			{:else if symbol.file}
				<img
					src={asset(`symbols/${symbol.file}` as AssetPath)}
					alt=""
					class="size-[1.15em] shrink-0"
				/>
			{:else}
				<span aria-hidden="true" class="text-xs text-text-2">{symbol.text}</span>
			{/if}
		{/each}
	</span>
{/if}
