<script lang="ts">
	import { onMount } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { asset, resolve } from '$app/paths';
	import { page } from '$app/state';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale, localizeHref, locales, type Locale } from '#lib/paraglide/runtime.js';
	import { localized, pathOf } from '#lib/ui/localized.ts';
	import favicon from '#lib/assets/favicon.svg';
	import { provideAccent } from '#lib/ui/accent-store.svelte.ts';
	import AccentStyle from '#lib/ui/AccentStyle.svelte';
	import Footer from '#lib/ui/Footer.svelte';
	import { keyToAction } from '#lib/ui/keyboard.ts';
	import KeyboardHelp from '#lib/ui/KeyboardHelp.svelte';
	import NavSearch from '#lib/ui/NavSearch.svelte';
	import Toast from '#lib/ui/Toast.svelte';
	import { provideToasts } from '#lib/ui/toast.svelte.ts';
	import AlertBell from '#lib/ui/AlertBell.svelte';
	import UserMenu from '#lib/ui/UserMenu.svelte';
	import type { LayoutProps } from './$types';
	import '../app.css';

	let { children, data }: LayoutProps = $props();
	let keyboardHelp: KeyboardHelp | undefined = $state();

	provideAccent();
	const toasts = provideToasts();
	// Segnale per i test E2E: da qui in poi la pagina risponde a tastiera e form (prima è solo HTML).
	onMount(() => {
		document.documentElement.dataset.hydrated = '';
		// dopo la cancellazione dell'account (fase 4 §8) la home arriva con ?deleted=1: un avviso, poi via dall'URL
		if (page.url.searchParams.get('deleted') === '1') {
			toasts.show(m.account_deleted());
			const url = new URL(page.url.href);
			url.searchParams.delete('deleted');
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- l'URL attuale, senza il parametro
			replaceState(url, page.state);
		}
	});
	const locale = $derived(getLocale());
	const languageNames = { it: m.language_it, en: m.language_en };
	const pathAndQuery = $derived(pathOf(page.url));
	/**
	 * Link alla stessa pagina nelle altre lingue (la query resta). Ricaricano la pagina (`data-sveltekit-reload`):
	 * la lingua viene dall'URL e i messaggi compilati non sono reattivi, quindi una navigazione lato client
	 * cambierebbe l'indirizzo lasciando testi e `<html lang>` nella lingua di prima.
	 */
	const href = (target: Locale) => resolve(localized(pathAndQuery, { locale: target }));
	/** "Accedi" torna alla pagina in cui si è (fase 4 §4.2). */
	const loginHref = $derived(
		`${resolve(localized('/login'))}?next=${encodeURIComponent(localizeHref(pathAndQuery))}`
	);

	/** Ricerca nella barra in alto (fase 9): non in home e nei risultati, che hanno la barra grande. */
	const showNavSearch = $derived(page.route.id !== '/' && page.route.id !== '/search');
	let navSearch: NavSearch | undefined = $state();
	/** `/` porta alla barra in alto, se un'altra barra della pagina non l'ha già preso (`ResultsSection`). */
	function onkeydown(event: KeyboardEvent) {
		if (event.defaultPrevented || !navSearch) return;
		const target = event.target instanceof HTMLElement ? event.target : null;
		if (target?.closest('dialog')) return; // l'elenco delle scorciatoie è aperto
		const targetIsInput =
			!!target && (target.matches('input, textarea, select') || target.isContentEditable);
		const action = keyToAction({
			key: event.key,
			targetIsInput,
			modifier: event.ctrlKey || event.metaKey || event.altKey
		});
		if (action.type !== 'focusSearch') return;
		event.preventDefault();
		void navSearch.open();
	}
</script>

<div class="flex min-h-dvh flex-col">
	<header class="relative border-b border-border px-4 py-3">
		<!-- min-h-8: the same height with or without the search lens (32px) -->
		<div class="mx-auto flex min-h-8 max-w-6xl items-center gap-2 sm:gap-4">
			<a
				class="flex items-center gap-2 text-lg font-semibold tracking-tight text-text"
				href={resolve(localized('/'))}
				aria-label={m.nav_home()}
			>
				<!-- Il simbolo di tap ({T}) nel colore d'accento. -->
				<svg class="size-6 shrink-0 text-accent" viewBox="0 0 100 100" aria-hidden="true">
					<circle cx="50" cy="50" r="50" fill="currentColor" />
					<path
						transform="translate(0 -1)"
						style="fill: var(--bg)"
						d="M85.332 59.918h-36.004l13.185-9.383c-4.898-3.887-10.566-5.828-16.984-5.828-3.211 0-5.414.613-6.59 1.836-1.184 1.227-1.777 3.445-1.777 6.654 0 8.873 4.563 18.34 13.691 28.396l-10.391 10.521c-12.09-14.705-18.129-27.844-18.129-39.424 0-6.928 2.086-12.447 6.27-16.545 4.18-4.098 9.746-6.148 16.668-6.148 8.453 0 17.664 3.215 27.641 9.635l7.728-13.182 4.692 33.468z"
					/>
				</svg>
				<!-- Sotto i 400px con "Accedi" o il menu utente non c'è posto per la scritta: resta il simbolo (il link ha l'aria-label). -->
				<span class="max-[399px]:sr-only">{m.app_name()}</span>
			</a>
			{#if showNavSearch}
				<NavSearch bind:this={navSearch} nlEnabled={data.nlEnabled} />
			{/if}
			<nav aria-label={m.nav_main()} class:ml-auto={!showNavSearch}>
				<ul class="flex items-center gap-0.5 text-sm sm:gap-1">
					<li>
						<a
							class="rounded px-1 py-1 text-text-2 hover:text-text sm:px-2"
							href={resolve(localized('/community'))}>{m.nav_community()}</a
						>
					</li>
					<li>
						<a
							class="rounded px-1 py-1 text-text-2 hover:text-text sm:px-2"
							href={resolve(localized('/sets'))}>{m.nav_sets()}</a
						>
					</li>
					<!-- on the narrowest phones the header keeps the bell and the menu: «Sintassi» is also linked from the home page -->
					<li class="max-[359px]:hidden">
						<a
							class="rounded px-1 py-1 text-text-2 hover:text-text sm:px-2"
							href={resolve(localized('/syntax'))}>{m.nav_syntax()}</a
						>
					</li>
				</ul>
			</nav>
			<nav aria-label={m.nav_language()} class="shrink-0">
				<ul class="flex items-center gap-0.5 text-sm sm:gap-1">
					{#each locales as target (target)}
						<li>
							<a
								class="rounded px-1 py-1 text-text-2 hover:text-text aria-[current=true]:bg-surface aria-[current=true]:text-text sm:px-2"
								href={href(target)}
								hreflang={target}
								data-sveltekit-reload
								lang={target}
								aria-current={target === locale ? 'true' : undefined}
							>
								<!-- Sui telefoni il codice (IT/EN), che sta nella riga con il resto. -->
								<span class="uppercase sm:hidden" aria-hidden="true">{target}</span>
								<span class="sr-only sm:not-sr-only">{languageNames[target]()}</span>
							</a>
						</li>
					{/each}
				</ul>
			</nav>
			{#if data.user}
				<!-- page.data: /notifications sets it to 0 once it has marked the alerts read -->
				<AlertBell unread={page.data.unreadAlerts ?? data.unreadAlerts} />
				<UserMenu name={data.user.name} />
			{:else if data.authEnabled && page.route.id !== '/login'}
				<!-- eslint-disable svelte/no-navigation-without-resolve -- resolve() in loginHref, più la query -->
				<a
					class="rounded px-1.5 py-1 text-sm font-medium text-text hover:text-accent sm:px-2"
					href={loginHref}
					rel="nofollow">{m.nav_login()}</a
				>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			{/if}
		</div>
	</header>

	<main class="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
		{@render children()}
	</main>

	<Footer onshortcuts={() => keyboardHelp?.open()} />
</div>

<svelte:window {onkeydown} />

<KeyboardHelp bind:this={keyboardHelp} />
<Toast />

<!-- Dopo `children`: in SSR la pagina ha già scritto l'accento nello store. -->
<AccentStyle />

<svelte:head>
	<link rel="icon" href={favicon} />
	<link rel="apple-touch-icon" href={asset('apple-touch-icon.png')} />
</svelte:head>
