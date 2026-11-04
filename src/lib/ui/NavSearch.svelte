<script lang="ts">
	import { tick } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import * as m from '#lib/paraglide/messages.js';
	import { goToSearch } from './go-search.ts';
	import { loadMode, NlSearch, type SearchMode } from './nl-search.svelte.ts';
	import SearchBar from './SearchBar.svelte';
	import { useToasts } from './toast.svelte.ts';

	/**
	 * Ricerca nella barra in alto (fase 9 §2): la barra della home in piccolo. Sul telefono una lente che la
	 * apre sopra la riga. Parte vuota e si svuota a ogni cambio di pagina.
	 */
	let { nlEnabled }: { nlEnabled: boolean } = $props();

	let value = $state('');
	/** Solo sul telefono: la barra aperta sopra il resto della riga. */
	let opened = $state(false);
	let focused = $state(false);
	// La modalità è quella scelta in home: si rilegge a ogni pagina e quando si entra nella barra, senza
	// interruttore qui (`localStorage` solo nel browser, quindi non nel primo HTML).
	let mode = $state<SearchMode>('syntax');
	const natural = $derived(nlEnabled && mode === 'natural');
	const nl = new NlSearch(useToasts());
	let bar: SearchBar | undefined = $state();

	afterNavigate(() => {
		mode = loadMode();
		value = '';
		opened = false;
		nl.cancel();
		bar?.reset();
	});

	function submit(text: string) {
		if (natural) void nl.submit(text);
		else void goToSearch(text);
	}

	function close() {
		opened = false;
		nl.cancel();
	}

	/** Apre la barra (sul telefono) e ci mette il cursore: il tasto `/` del layout. */
	export async function open() {
		mode = loadMode();
		opened = true;
		await tick();
		bar?.focus();
	}

	function onkeydown(event: KeyboardEvent) {
		// Esc con i suggerimenti aperti li chiude soltanto (SearchBar): qui arriva già gestito.
		if (event.key !== 'Escape' || event.defaultPrevented) return;
		// gestito qui: la pagina carta non deve anche tornare indietro (anche dalla × o da «Annulla»)
		event.preventDefault();
		if (opened) close();
		if (event.target instanceof HTMLElement) event.target.blur();
	}
</script>

<!-- Esc arriva qui dall'input della barra, che ha già il suo ruolo (combobox). -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class="ml-auto flex shrink-0 items-center sm:ml-0 sm:min-w-0 sm:flex-1"
	onfocusin={() => {
		focused = true;
		mode = loadMode();
	}}
	onfocusout={() => (focused = false)}
	{onkeydown}
>
	<button
		type="button"
		class="shrink-0 rounded p-1.5 text-text-2 hover:text-text sm:hidden"
		aria-label={m.nav_search_open()}
		onclick={open}
	>
		<svg class="size-5" viewBox="0 0 20 20" fill="none" aria-hidden="true">
			<circle cx="8.5" cy="8.5" r="5.5" stroke="currentColor" stroke-width="2" />
			<path d="m13 13 4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
		</svg>
	</button>
	<div
		class="{opened
			? 'absolute inset-0 z-30 flex items-center gap-2 bg-bg px-4'
			: 'hidden'} sm:static sm:z-auto sm:flex sm:w-full sm:max-w-sm sm:bg-transparent sm:px-0"
	>
		<div class="relative min-w-0 flex-1">
			<SearchBar
				bind:this={bar}
				bind:value
				compact
				{natural}
				label={natural ? undefined : m.nav_search_label()}
				placeholder={natural ? undefined : m.nav_search_placeholder()}
				busy={nl.pending}
				oncancel={() => nl.cancel()}
				onsubmit={submit}
			/>
			{#if !value && !focused}
				<kbd
					aria-hidden="true"
					class="pointer-events-none absolute top-1/2 right-2 hidden -translate-y-1/2 rounded border border-border px-1.5 font-sans text-xs text-text-2 sm:block"
					>/</kbd
				>
			{/if}
		</div>
		{#if opened}
			<button
				type="button"
				class="rounded p-1.5 text-text-2 hover:text-text sm:hidden"
				aria-label={m.nav_search_close()}
				onclick={close}
			>
				<svg class="size-5" viewBox="0 0 20 20" fill="none" aria-hidden="true">
					<path
						d="m5 5 10 10M15 5 5 15"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
					/>
				</svg>
			</button>
		{/if}
	</div>
</div>
