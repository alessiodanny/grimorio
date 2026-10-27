<script lang="ts">
	import { onMount } from 'svelte';
	import type { Path } from '$app/types';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale, localizeHref, locales, type Locale } from '#lib/paraglide/runtime.js';
	import favicon from '#lib/assets/favicon.svg';
	import { provideAccent } from '#lib/ui/accent-store.svelte.ts';
	import AccentStyle from '#lib/ui/AccentStyle.svelte';
	import Footer from '#lib/ui/Footer.svelte';
	import type { LayoutProps } from './$types';
	import '../app.css';

	let { children }: LayoutProps = $props();

	provideAccent();
	// Segnale per i test E2E: da qui in poi la pagina risponde a tastiera e form (prima è solo HTML).
	onMount(() => {
		document.documentElement.dataset.hydrated = '';
	});
	const locale = $derived(getLocale());
	const languageNames = { it: m.language_it, en: m.language_en };
	const pathAndQuery = $derived(page.url.pathname + page.url.search);
	/**
	 * Link alla stessa pagina nelle altre lingue (la query resta). Ricaricano la pagina (`data-sveltekit-reload`):
	 * la lingua viene dall'URL e i messaggi compilati non sono reattivi, quindi una navigazione lato client
	 * cambierebbe l'indirizzo lasciando testi e `<html lang>` nella lingua di prima.
	 */
	const href = (target: Locale) => resolve(localizeHref(pathAndQuery, { locale: target }) as Path);
</script>

<div class="flex min-h-dvh flex-col">
	<header class="border-b border-border px-4 py-3">
		<div class="mx-auto flex max-w-6xl items-center gap-4">
			<a
				class="flex items-center gap-2 text-lg font-semibold tracking-tight text-text"
				href={resolve(localizeHref('/') as Path)}
				aria-label={m.nav_home()}
			>
				<svg class="size-6 text-accent" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
					<path d="M12 2 21 12 12 22 3 12Z" />
				</svg>
				{m.app_name()}
			</a>
			<nav aria-label={m.nav_main()} class="ml-auto">
				<ul class="flex items-center gap-1 text-sm">
					<li>
						<a
							class="rounded px-2 py-1 text-text-2 hover:text-text"
							href={resolve(localizeHref('/sets') as Path)}>{m.nav_sets()}</a
						>
					</li>
					<li>
						<a
							class="rounded px-2 py-1 text-text-2 hover:text-text"
							href={resolve(localizeHref('/syntax') as Path)}>{m.nav_syntax()}</a
						>
					</li>
				</ul>
			</nav>
			<nav aria-label={m.nav_language()}>
				<ul class="flex items-center gap-1 text-sm">
					{#each locales as target (target)}
						<li>
							<a
								class="rounded px-2 py-1 text-text-2 hover:text-text aria-[current=true]:bg-surface aria-[current=true]:text-text"
								href={href(target)}
								hreflang={target}
								data-sveltekit-reload
								lang={target}
								aria-current={target === locale ? 'true' : undefined}
							>
								{languageNames[target]()}
							</a>
						</li>
					{/each}
				</ul>
			</nav>
		</div>
	</header>

	<main class="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
		{@render children()}
	</main>

	<Footer />
</div>

<!-- Dopo `children`: in SSR la pagina ha già scritto l'accento nello store. -->
<AccentStyle />

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>
