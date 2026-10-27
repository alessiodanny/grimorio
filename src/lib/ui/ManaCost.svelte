<script lang="ts">
	import { parseManaCost, type ManaColor } from './mana.ts';

	/** Costo di mana come arriva dall'indice, per esempio `{2}{R}` o `{1}{W} // {2}{U}`. */
	let { cost }: { cost: string | null | undefined } = $props();

	const symbols = $derived(parseManaCost(cost));
	const fill = (color: ManaColor) => `fill: var(--mana-${color})`;
	const fontSize = (text: string) => (text.length > 1 ? 8 : 11);
</script>

{#if symbols.length > 0}
	<span role="img" aria-label={cost} class="inline-flex items-center gap-0.5 align-middle">
		{#each symbols as symbol, i (i)}
			{#if symbol.kind === 'sep'}
				<span aria-hidden="true" class="px-0.5 text-text-2">//</span>
			{:else}
				<svg viewBox="0 0 20 20" class="size-[1.15em] shrink-0" aria-hidden="true">
					{#if symbol.kind === 'hybrid'}
						<path d="M16.36 3.64A9 9 0 0 0 3.64 16.36Z" style={fill(symbol.left)} />
						<path d="M3.64 16.36A9 9 0 0 0 16.36 3.64Z" style={fill(symbol.right)} />
					{:else if symbol.kind === 'diamond'}
						<polygon points="10,0.5 19.5,10 10,19.5 0.5,10" style={fill('c')} />
					{:else}
						<circle cx="10" cy="10" r="9" style={fill(symbol.fill)} />
					{/if}
					{#if symbol.kind !== 'hybrid'}
						<text
							x="10"
							y="10.5"
							text-anchor="middle"
							dominant-baseline="central"
							font-size={fontSize(symbol.text)}
							font-weight="700"
							style="fill: var(--mana-ink)">{symbol.text}</text
						>
					{/if}
				</svg>
			{/if}
		{/each}
	</span>
{/if}
