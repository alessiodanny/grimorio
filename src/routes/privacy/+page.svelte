<script lang="ts">
	import { PUBLIC_CONTACT_EMAIL } from '$app/env/public';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { pageMeta } from '#lib/ui/seo.ts';
	import SeoHead from '#lib/ui/SeoHead.svelte';
	import { siteOrigin } from '#lib/ui/site-origin.ts';

	const meta = $derived(
		pageMeta('/privacy', getLocale(), siteOrigin(), {
			title: m.privacy_title(),
			description: m.privacy_description()
		})
	);

	const sections = [
		{
			heading: m.privacy_ip_heading,
			text: m.privacy_ip
		},
		{
			heading: m.privacy_cloudflare_heading,
			text: m.privacy_cloudflare,
			policy: { name: 'Cloudflare', url: 'https://www.cloudflare.com/privacypolicy/' }
		},
		{
			heading: m.privacy_scryfall_heading,
			text: m.privacy_scryfall,
			policy: { name: 'Scryfall', url: 'https://scryfall.com/docs/privacy' }
		},
		{
			heading: m.privacy_storage_heading,
			text: m.privacy_storage
		}
	];
</script>

<SeoHead {meta} />

<article class="mx-auto max-w-2xl leading-relaxed">
	<h1 class="text-2xl font-semibold">{m.privacy_heading()}</h1>
	<p class="mt-3">{m.privacy_intro()}</p>
	{#each sections as section (section.heading)}
		<h2 class="mt-6 text-lg font-semibold">{section.heading()}</h2>
		<p class="mt-1 text-text-2">{section.text()}</p>
		{#if section.policy}
			<p class="mt-1 text-sm text-text-2">
				{m.privacy_policies()}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- sito esterno -->
				<a class="text-text underline hover:text-accent" href={section.policy.url} rel="noopener"
					>{section.policy.name}</a
				>.
			</p>
		{/if}
	{/each}
	{#if PUBLIC_CONTACT_EMAIL}
		<p class="mt-6">
			{m.privacy_contact()}
			<a class="text-text underline hover:text-accent" href="mailto:{PUBLIC_CONTACT_EMAIL}"
				>{PUBLIC_CONTACT_EMAIL}</a
			>.
		</p>
	{/if}
</article>
