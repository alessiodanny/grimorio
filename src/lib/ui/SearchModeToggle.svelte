<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import type { SearchMode } from './nl-search.svelte.ts';

	/** Sintassi / Linguaggio naturale (spec fase 3 §8); `onchange` riceve la modalità scelta. */
	let { mode, onchange }: { mode: SearchMode; onchange: (mode: SearchMode) => void } = $props();

	const options: { mode: SearchMode; label: () => string }[] = [
		{ mode: 'syntax', label: m.nl_mode_syntax },
		{ mode: 'natural', label: m.nl_mode_natural }
	];
</script>

<div
	role="group"
	aria-label={m.nl_mode_label()}
	class="inline-flex rounded-lg border border-border bg-surface p-0.5 text-sm"
>
	{#each options as option (option.mode)}
		<button
			type="button"
			class="rounded-md px-3 py-1 text-text-2 hover:text-text aria-pressed:bg-accent-ink aria-pressed:text-text"
			aria-pressed={mode === option.mode}
			onclick={() => onchange(option.mode)}>{option.label()}</button
		>
	{/each}
</div>
