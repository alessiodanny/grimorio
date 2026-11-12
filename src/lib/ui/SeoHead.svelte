<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import type { PageMeta } from './seo.ts';

	/** `null` (dati non ancora disponibili): solo il nome del sito come titolo. Altrimenti titolo, descrizione, link canonico e `hreflang` tra le lingue, Open Graph (con immagine se c'è). */
	let { meta }: { meta: PageMeta | null } = $props();
</script>

<svelte:head>
	{#if meta}
		<title>{meta.title}</title>
		<meta name="description" content={meta.description} />
		<link rel="canonical" href={meta.url} />
		<link rel="alternate" hreflang="it" href={meta.alternates.it} />
		<link rel="alternate" hreflang="en" href={meta.alternates.en} />
		<link rel="alternate" hreflang="x-default" href={meta.alternates.en} />
		<meta property="og:type" content="website" />
		<meta property="og:site_name" content={m.app_name()} />
		<meta property="og:title" content={meta.title} />
		<meta property="og:description" content={meta.description} />
		<meta property="og:url" content={meta.url} />
		{#if meta.ogImage}
			<meta property="og:image" content={meta.ogImage} />
			{#if meta.ogImageWide}
				<meta property="og:image:width" content="1200" />
				<meta property="og:image:height" content="630" />
				<meta name="twitter:card" content="summary_large_image" />
			{/if}
		{/if}
	{:else}
		<title>{m.app_name()}</title>
	{/if}
</svelte:head>
