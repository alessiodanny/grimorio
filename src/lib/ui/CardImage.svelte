<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import type { ImageRef } from '#lib/query/types.ts';

	/** `names`: il nome da usare come testo alternativo per la faccia davanti e per quella dietro. */
	let { image, names }: { image: ImageRef | null; names: { front: string; back: string } } =
		$props();

	let flipped = $state(false);
	const src = $derived(flipped && image?.back ? image.back : image?.normal);
</script>

<div class="mx-auto w-full max-w-sm space-y-3">
	{#if src}
		<!-- Immagine intera, senza ritagli: sotto la carta ci sono artista e copyright. -->
		<img
			{src}
			alt={flipped ? names.back : names.front}
			width="488"
			height="680"
			class="h-auto w-full rounded-[4.5%] bg-surface"
		/>
	{:else}
		<div
			class="flex aspect-[488/680] w-full items-center justify-center rounded-[4.5%] bg-surface p-4 text-center text-text-2"
		>
			{m.preview_no_image()}
		</div>
	{/if}
	{#if image?.back}
		<button
			type="button"
			aria-pressed={flipped}
			aria-label={m.card_flip()}
			class="flex w-full items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:border-accent"
			onclick={() => (flipped = !flipped)}
		>
			<svg
				viewBox="0 0 24 24"
				class="size-4"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				aria-hidden="true"
			>
				<path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5" />
			</svg>
			{m.card_flip()}
		</button>
	{/if}
</div>
