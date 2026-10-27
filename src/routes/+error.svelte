<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { Path } from '$app/types';
	import * as m from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';

	/** 404 della pagina di una stampa, 404 di un'altra pagina, o qualunque altro errore. */
	const notFound = $derived(page.status === 404);
	const heading = $derived(
		notFound
			? page.route.id?.startsWith('/card/')
				? m.card_not_found()
				: m.error_not_found()
			: m.error_generic()
	);
</script>

<svelte:head>
	<title>{m.error_title({ heading })}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<section class="mx-auto max-w-xl py-16 text-center">
	<p class="text-sm text-text-2">{page.status}</p>
	<h1 class="mt-2 text-2xl font-semibold">{heading}</h1>
	<p class="mt-3 text-text-2">{notFound ? m.error_not_found_hint() : m.error_generic_hint()}</p>
	{#if page.error?.id}
		<p class="mt-2 text-sm text-text-2">{m.error_code({ id: page.error.id })}</p>
	{/if}
	<a
		class="mt-6 inline-block text-accent underline underline-offset-2"
		href={resolve(localizeHref('/') as Path)}>{m.error_back_home()}</a
	>
</section>
