<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import { useToasts } from './toast.svelte.ts';

	/** L'avviso in vista (uno alla volta): non prende il focus, Esc o il pulsante lo chiudono. */
	const toasts = useToasts();
	const current = $derived(toasts.current);

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && current) toasts.dismiss(current.id);
	}
</script>

<svelte:window {onkeydown} />

<!-- La regione resta sempre nel DOM: gli screen reader annunciano i messaggi che vi compaiono. -->
<div
	class="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4 sm:inset-x-auto sm:right-4 sm:justify-end"
	role={current?.kind === 'error' ? 'alert' : 'status'}
	aria-live={current?.kind === 'error' ? 'assertive' : 'polite'}
>
	{#if current}
		{#key current.id}
			<div
				class="pointer-events-auto flex max-w-md items-start gap-3 rounded-lg border bg-surface px-4 py-3 text-sm shadow-lg {current.kind ===
				'error'
					? 'border-[#a24848]'
					: 'border-border'}"
				data-testid="toast"
			>
				<p class="flex-1">{current.message}</p>
				<button
					type="button"
					class="-my-1 rounded px-2 py-1 text-text-2 hover:text-text"
					aria-label={m.toast_close()}
					onclick={() => toasts.dismiss(current.id)}>✕</button
				>
			</div>
		{/key}
	{/if}
</div>
