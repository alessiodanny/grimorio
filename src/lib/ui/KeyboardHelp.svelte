<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import { keyToAction } from './keyboard.ts';

	let dialog: HTMLDialogElement | undefined = $state();

	/** Le scorciatoie di `keyboard.ts`, nell'ordine in cui servono. */
	const SHORTCUTS: { keys: (string | (() => string))[]; label: () => string }[] = [
		{ keys: ['/'], label: m.keys_search },
		{ keys: ['j', '↓'], label: m.keys_next },
		{ keys: ['k', '↑'], label: m.keys_prev },
		{ keys: [m.keys_enter_key], label: m.keys_enter },
		{ keys: ['v'], label: m.keys_view },
		{ keys: ['←', '→'], label: m.keys_page },
		{ keys: ['Esc'], label: m.keys_escape },
		{ keys: ['?'], label: m.keys_help }
	];

	export function open() {
		dialog?.showModal();
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.defaultPrevented || dialog?.open) return;
		const target = event.target instanceof HTMLElement ? event.target : null;
		const targetIsInput =
			!!target && (target.matches('input, textarea, select') || target.isContentEditable);
		const action = keyToAction({
			key: event.key,
			targetIsInput,
			modifier: event.ctrlKey || event.metaKey || event.altKey
		});
		if (action.type !== 'help') return;
		event.preventDefault();
		open();
	}
</script>

<svelte:window {onkeydown} />

<!-- Modale nativa: Esc la chiude, il focus resta dentro finché è aperta. Un clic fuori la chiude. -->
<dialog
	bind:this={dialog}
	aria-labelledby="keys-title"
	class="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-lg border border-border bg-surface p-5 text-text backdrop:bg-black/60"
	onclick={(event) => {
		if (event.target === dialog) dialog.close();
	}}
>
	<div class="flex items-center justify-between gap-4">
		<h2 id="keys-title" class="text-lg font-semibold">{m.keys_title()}</h2>
		<button
			type="button"
			class="rounded px-2 py-1 text-sm text-text-2 hover:text-text"
			onclick={() => dialog?.close()}>{m.keys_close()}</button
		>
	</div>
	<dl class="mt-4 grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-2 text-sm">
		{#each SHORTCUTS as { keys, label } (label)}
			<dt class="flex gap-1">
				{#each keys as key, i (i)}
					<kbd class="rounded border border-border bg-bg px-1.5 py-0.5 font-mono text-xs"
						>{typeof key === 'string' ? key : key()}</kbd
					>
				{/each}
			</dt>
			<dd class="text-text-2">{label()}</dd>
		{/each}
	</dl>
</dialog>
