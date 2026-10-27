<script lang="ts">
	import { asset } from '$app/paths';
	import type { AssetPath } from '$app/types';
	import { parseRulesText } from './mana.ts';

	/** Testo di una carta con i simboli `{T}`, `{2}{W}`, ... disegnati come nelle carte. */
	let { text, class: className = '' }: { text: string | null | undefined; class?: string } =
		$props();

	const parts = $derived(parseRulesText(text));
</script>

<p class="whitespace-pre-line {className}">
	{#each parts as part, i (i)}{#if part.kind === 'text'}{part.text}{:else}<img
				src={asset(`symbols/${part.file}` as AssetPath)}
				alt={part.text}
				class="mx-px inline-block size-[1em] align-[-0.125em]"
			/>{/if}{/each}
</p>
