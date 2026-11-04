<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { diagnosticMessage } from './diagnostic-message.ts';
	import { diagnostics, highlight } from './highlight.ts';
	import { suggestAt, type SuggestKind } from './suggest.ts';

	/** `lang` è la lingua del nome trovato; vuota per chiavi e valori, che si calcolano qui. */
	type Suggestion = { name: string; lang: string };

	let {
		value = $bindable(),
		autofocus = false,
		natural = false,
		busy = false,
		compact = false,
		label,
		placeholder,
		oncancel,
		onsubmit
	}: {
		value: string;
		autofocus?: boolean;
		/** Linguaggio naturale (fase 3): niente colori, suggerimenti né messaggi della sintassi. */
		natural?: boolean;
		/** Una frase è in traduzione: la barra lo dice e offre "Annulla" (`oncancel`). */
		busy?: boolean;
		/** Barra piccola per la barra in alto (fase 9): messaggi e stato in un riquadro sotto, che non allunga la riga. */
		compact?: boolean;
		/** Nome accessibile e segnaposto, se diversi da quelli della ricerca principale. */
		label?: string;
		placeholder?: string;
		oncancel?: () => void;
		onsubmit: (q: string) => void;
	} = $props();

	const DEBOUNCE_MS = 120;
	const MAX_SUGGESTIONS = 10;

	const uid = $props.id();
	const listId = `${uid}-list`;
	const messagesId = `${uid}-messages`;
	const optionId = (i: number) => `${uid}-option-${i}`;

	let input: HTMLInputElement | undefined = $state();
	let overlay: HTMLDivElement | undefined = $state();
	let focused = $state(false);
	let suggestions = $state<Suggestion[]>([]);
	let active = $state(-1);
	let dismissed = $state(false);
	/** Cosa sono le voci aperte e quale parte della query sostituiscono (chiavi e valori). */
	let mode: SuggestKind = 'name';
	let range = { start: 0, end: 0 };

	const spans = $derived(natural ? [] : highlight(value));
	const diag = $derived(natural ? { error: null, warnings: [] } : diagnostics(value));
	const hasMessages = $derived(diag.error !== null || diag.warnings.length > 0);
	const open = $derived(focused && !dismissed && suggestions.length > 0);

	/** Misure di barra e livello colorato: le stesse per i due, se no i colori non stanno sotto il testo. */
	const size = $derived(
		compact
			? { box: 'rounded-lg', text: 'px-2.5 py-1.5 text-sm leading-5', input: 'h-8 rounded-lg' }
			: { box: 'rounded-xl', text: 'px-4 py-3 text-base leading-6', input: 'h-12 rounded-xl' }
	);

	/** Mette il cursore nella barra (la barra in alto, con `/`). */
	export function focus() {
		input?.focus();
	}

	/** Via suggerimenti e richieste in corso: la barra in alto, che resta tra una pagina e l'altra. */
	export function reset() {
		cancelPending();
		suggestions = [];
		active = -1;
		dismissed = false;
	}

	let timer: ReturnType<typeof setTimeout> | undefined;
	let controller: AbortController | undefined;

	function cancelPending() {
		clearTimeout(timer);
		controller?.abort();
		controller = undefined;
	}

	async function fetchSuggestions(text: string) {
		controller?.abort();
		const own = new AbortController();
		controller = own;
		try {
			const url = `${resolve('/api/autocomplete')}?q=${encodeURIComponent(text)}`;
			const res = await fetch(url, { signal: own.signal });
			const data: unknown = res.ok ? await res.json() : [];
			if (own.signal.aborted) return;
			suggestions = Array.isArray(data) ? (data as Suggestion[]).slice(0, MAX_SUGGESTIONS) : [];
			active = -1;
		} catch {
			// Richiesta annullata o fallita: nessun suggerimento, la ricerca resta utilizzabile.
			if (!own.signal.aborted) suggestions = [];
		}
	}

	/** Ricalcola i suggerimenti per il testo e il caret attuali. */
	function refresh() {
		if (natural) return;
		dismissed = false;
		cancelPending();
		const found = suggestAt(value, input?.selectionStart ?? value.length);
		if (found.kind === 'name') {
			// I nomi arrivano dal server: le voci di prima restano finché non arrivano le nuove.
			if (mode !== 'name') {
				suggestions = [];
				active = -1;
			}
			mode = 'name';
			const text = value.trim();
			timer = setTimeout(() => void fetchSuggestions(text), DEBOUNCE_MS);
		} else if (found.kind === null) {
			mode = 'name';
			suggestions = [];
			active = -1;
		} else {
			mode = found.kind;
			range = { start: found.replaceStart, end: found.replaceEnd };
			suggestions = found.items.map((name) => ({ name, lang: '' }));
			active = -1;
		}
	}

	function submit(q: string) {
		cancelPending();
		suggestions = [];
		active = -1;
		onsubmit(q.trim());
	}

	async function insert(text: string) {
		const caret = range.start + text.length;
		value = value.slice(0, range.start) + text + value.slice(range.end);
		await tick();
		input?.setSelectionRange(caret, caret);
		refresh();
	}

	function choose(item: Suggestion) {
		if (mode !== 'name') return void insert(item.name);
		const escaped = item.name.replace(/[\\"]/g, '\\$&');
		value = `!"${escaped}"`;
		submit(value);
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			if (open) {
				event.preventDefault();
				dismissed = true;
				active = -1;
			}
		} else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			if (suggestions.length === 0) return;
			event.preventDefault();
			if (!open) {
				dismissed = false;
				return;
			}
			const last = suggestions.length - 1;
			if (event.key === 'ArrowDown') active = active >= last ? 0 : active + 1;
			else active = active <= 0 ? last : active - 1;
		} else if (event.key === 'Enter' && open && active >= 0) {
			event.preventDefault();
			choose(suggestions[active]);
		}
	}

	// Il testo trasparente dell'input scorre da solo quando è più lungo della barra:
	// il livello colorato lo segue finché l'input ha il focus.
	$effect(() => {
		if (!focused || !input || !overlay) return;
		let frame = 0;
		const follow = () => {
			if (overlay && input && overlay.scrollLeft !== input.scrollLeft) {
				overlay.scrollLeft = input.scrollLeft;
			}
			frame = requestAnimationFrame(follow);
		};
		follow();
		return () => cancelAnimationFrame(frame);
	});

	$effect(() => {
		if (autofocus) input?.focus();
	});

	$effect(() => cancelPending);
</script>

<form
	role="search"
	class="w-full {compact ? 'relative' : ''}"
	onsubmit={(event) => {
		event.preventDefault();
		submit(value);
	}}
>
	<div class="relative">
		<div
			class="relative flex items-center {size.box} border border-border bg-surface focus-within:border-accent"
		>
			<div
				bind:this={overlay}
				aria-hidden="true"
				class="pointer-events-none absolute inset-0 overflow-hidden {size.text} font-mono whitespace-pre"
			>
				{#each spans as span, i (i)}<span class="hl-{span.cls}">{span.text}</span>{/each}
			</div>
			<input
				bind:this={input}
				bind:value
				type="text"
				role="combobox"
				aria-label={label ?? (natural ? m.nl_label() : m.search_label())}
				aria-autocomplete="list"
				aria-expanded={open}
				aria-controls={listId}
				aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
				aria-describedby={hasMessages ? messagesId : undefined}
				aria-invalid={diag.error !== null}
				placeholder={placeholder ?? (natural ? m.nl_placeholder() : m.search_placeholder())}
				readonly={busy}
				autocomplete="off"
				autocapitalize="off"
				autocorrect="off"
				spellcheck="false"
				enterkeyhint="search"
				class="relative {size.input} w-full bg-transparent {size.text} caret-text outline-none selection:bg-accent/30 placeholder:text-text-2 {natural
					? 'text-text'
					: 'font-mono text-transparent'}"
				oninput={refresh}
				onkeydown={onKeydown}
				onfocus={() => (focused = true)}
				onblur={() => (focused = false)}
			/>
		</div>

		<ul
			id={listId}
			role="listbox"
			aria-label={m.search_suggestions()}
			hidden={!open}
			class="absolute inset-x-0 top-full {compact
				? 'z-20'
				: 'z-10'} mt-1 max-h-80 overflow-y-auto rounded-xl border border-border bg-surface py-1 shadow-lg"
		>
			{#each suggestions as item, i (item.name)}
				<!-- Il focus resta sull'input (combobox): il mouse sceglie, la tastiera passa dall'input. -->
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<li
					id={optionId(i)}
					role="option"
					aria-selected={i === active}
					class="flex cursor-pointer items-baseline justify-between gap-3 px-4 py-2 text-text aria-selected:bg-accent-ink"
					onmousedown={(event) => event.preventDefault()}
					onclick={() => choose(item)}
					onmousemove={() => (active = i)}
				>
					<span>{item.name}</span>
					{#if item.lang && item.lang !== 'en'}
						<span
							class="text-xs text-text-2 uppercase"
							title={m.search_suggestion_lang({ lang: item.lang })}>{item.lang}</span
						>
					{/if}
				</li>
			{/each}
		</ul>
	</div>

	<button type="submit" class="sr-only">{m.search_submit()}</button>

	{#snippet status()}
		{#if busy}
			<p class="mt-2 flex items-center gap-3 text-sm text-text-2" role="status">
				<span>{m.nl_busy()}</span>
				{#if oncancel}
					<button type="button" class="text-text underline hover:text-accent" onclick={oncancel}
						>{m.nl_cancel()}</button
					>
				{/if}
			</p>
		{/if}

		{#if hasMessages}
			<ul id={messagesId} class="mt-2 space-y-1 text-sm">
				{#if diag.error}
					<li class="text-[#ff8a80]">
						<span class="font-semibold">{m.search_error()}:</span>
						{diagnosticMessage(diag.error)}
					</li>
				{/if}
				{#each diag.warnings as warning, i (i)}
					<li class="text-[#e5c07b]">
						<span class="font-semibold">{m.search_warning()}:</span>
						{diagnosticMessage(warning)}
					</li>
				{/each}
			</ul>
		{/if}
	{/snippet}

	{#if !compact}
		{@render status()}
	{:else if busy || hasMessages}
		<!-- Nella barra in alto: sotto la barra, sopra la pagina, come l'elenco dei suggerimenti; i messaggi
		     solo mentre si scrive (e i suggerimenti sono chiusi), lo stato della traduzione sempre. -->
		<div
			hidden={!busy && (!focused || open)}
			class="absolute inset-x-0 top-full z-20 mt-1 rounded-lg border border-border bg-surface px-3 pb-2 shadow-lg"
		>
			{@render status()}
		</div>
	{/if}
</form>

<style>
	/* Il focus si vede sul bordo della barra (accento), non con l'anello globale attorno all'input. */
	input:focus-visible {
		outline: none;
	}
	.hl-plain {
		color: var(--text);
	}
	.hl-key {
		color: #8fb4e8;
	}
	.hl-op {
		color: var(--text-2);
	}
	.hl-color {
		color: #ef9f27;
	}
	.hl-num {
		color: #9ad07a;
	}
	.hl-str {
		color: #e5c07b;
	}
	.hl-regex {
		color: #c9a0dc;
	}
	.hl-paren {
		color: var(--text-2);
	}
	.hl-kw {
		color: #c9a0dc;
		font-weight: 600;
	}
	.hl-error,
	.hl-warn {
		text-decoration-line: underline;
		text-decoration-style: wavy;
		text-underline-offset: 4px;
	}
	.hl-error {
		color: #ff8a80;
		text-decoration-color: #ff5c5c;
	}
	.hl-warn {
		color: #e5c07b;
		text-decoration-color: #e5c07b;
	}
</style>
