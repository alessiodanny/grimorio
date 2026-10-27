<script lang="ts">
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
			class="group rounded-full"
			aria-pressed={on}
			aria-label={label()}
			title={label()}
			onclick={() => onchange(togglePip(value, pip))}
		>
			<svg viewBox="0 0 32 32" class="size-8" aria-hidden="true">
				{#if pip === 'c'}
					<polygon
						points="16,2 30,16 16,30 2,16"
						stroke-width="2"
						stroke-linejoin="round"
						style="stroke: var(--mana-c); fill: {on ? 'var(--mana-c)' : 'var(--surface)'}"
					/>
				{:else}
					<circle
						cx="16"
						cy="16"
						r="14"
						stroke-width="2"
						style="stroke: var(--mana-{pip}); fill: {on ? `var(--mana-${pip})` : 'var(--surface)'}"
					/>
				{/if}
				<text
					x="16"
					y="16.5"
					text-anchor="middle"
					dominant-baseline="central"
					font-size="14"
					font-weight="700"
					style="fill: {on ? 'var(--mana-ink)' : `var(--mana-${pip})`}">{pip.toUpperCase()}</text
				>
			</svg>
		</button>
	{/each}
</div>
