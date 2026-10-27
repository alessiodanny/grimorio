<script lang="ts">
	import { asset } from '$app/paths';
	import type { AssetPath } from '$app/types';
	import * as m from '#lib/paraglide/messages.js';
	import { activePips, togglePip, type Pip } from './pips.ts';

	/** `value` è la query; `onchange` riceve la query con il termine `c:` aggiornato. */
	let { value, onchange }: { value: string; onchange: (q: string) => void } = $props();

	const PIPS: { pip: Pip; label: () => string }[] = [
		{ pip: 'w', label: m.pip_w },
		{ pip: 'u', label: m.pip_u },
		{ pip: 'b', label: m.pip_b },
		{ pip: 'r', label: m.pip_r },
		{ pip: 'g', label: m.pip_g },
		{ pip: 'c', label: m.pip_c },
		{ pip: 'm', label: m.pip_m }
	];

	const active = $derived(activePips(value));
</script>

<div role="group" aria-label={m.pips_label()} class="flex flex-wrap items-center gap-2">
	{#each PIPS as { pip, label } (pip)}
		{@const on = active.has(pip)}
		<button
			type="button"
			class="rounded-full p-0.5 ring-2 transition {on
				? 'ring-text'
				: 'opacity-45 ring-transparent grayscale-[60%] hover:opacity-80 hover:grayscale-0'}"
			aria-pressed={on}
			aria-label={label()}
			title={label()}
			onclick={() => onchange(togglePip(value, pip))}
		>
			{#if pip === 'm'}
				<!-- Il multicolore non ha un simbolo ufficiale: un tondo oro come le carte multicolori. -->
				<svg viewBox="0 0 32 32" class="size-7" aria-hidden="true">
					<circle cx="16" cy="16" r="15" style="fill: var(--mana-m)" />
					<text
						x="16"
						y="16.5"
						text-anchor="middle"
						dominant-baseline="central"
						font-size="15"
						font-weight="700"
						style="fill: var(--mana-ink)">M</text
					>
				</svg>
			{:else}
				<img src={asset(`symbols/${pip.toUpperCase()}.svg` as AssetPath)} alt="" class="size-7" />
			{/if}
		</button>
	{/each}
</div>
