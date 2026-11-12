<script lang="ts">
	import { PUBLIC_CONTACT_EMAIL } from '$app/env/public';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { pageMeta } from '#lib/ui/seo.ts';
	import SeoHead from '#lib/ui/SeoHead.svelte';
	import { siteOrigin } from '#lib/ui/site-origin.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const meta = $derived(
		pageMeta('/privacy', getLocale(), siteOrigin(), {
			title: m.privacy_title(),
			description: data.authEnabled ? m.privacy_description_accounts() : m.privacy_description()
		})
	);

	const baseSections = [
		{
			heading: m.privacy_ip_heading,
			text: m.privacy_ip
		},
		{
			heading: m.privacy_cloudflare_heading,
			text: m.privacy_cloudflare,
			policies: [{ name: 'Cloudflare', url: 'https://www.cloudflare.com/privacypolicy/' }]
		},
		{
			heading: m.privacy_scryfall_heading,
			text: m.privacy_scryfall,
			policies: [{ name: 'Scryfall', url: 'https://scryfall.com/docs/privacy' }]
		},
		{
			heading: m.privacy_storage_heading,
			text: m.privacy_storage
		},
		// fase 11: i totali giornalieri delle pagine viste
		{
			heading: m.privacy_usage_heading,
			text: m.privacy_usage
		},
		// fase 8: chiunque può scrivere, anche senza account
		{
			heading: m.privacy_feedback_heading,
			text: m.privacy_feedback
		}
	];

	// la sezione sulla ricerca in linguaggio naturale c'è solo quando la modalità è accesa
	const nlSection = {
		heading: m.privacy_nl_heading,
		text: m.privacy_nl,
		policies: [{ name: 'Anthropic', url: 'https://www.anthropic.com/legal/privacy' }]
	};
	// e quella sugli account solo quando l'accesso è attivo (fase 4 §9)
	const accountSection = {
		heading: m.privacy_account_heading,
		text: m.privacy_account,
		policies: [
			{ name: 'Google', url: 'https://policies.google.com/privacy' },
			{ name: 'Discord', url: 'https://discord.com/privacy' }
		]
	};
	// fase 10 §2, §7.2: what push keeps and who delivers it, with the accounts
	const pushSection = {
		heading: m.privacy_push_heading,
		text: m.privacy_push
	};
	// fase 10 parte H §4: the card scan, with an account and the scan on
	const scanSection = {
		heading: m.privacy_scan_heading,
		text: m.privacy_scan,
		policies: [{ name: 'Anthropic', url: 'https://www.anthropic.com/legal/privacy' }]
	};
	type Section = {
		heading: () => string;
		text: () => string;
		policies?: { name: string; url: string }[];
	};
	const sections: Section[] = $derived([
		...baseSections,
		...(data.authEnabled ? [accountSection, pushSection] : []),
		...(data.nlEnabled ? [nlSection] : []),
		...(data.authEnabled && data.scanEnabled ? [scanSection] : [])
	]);
</script>

<SeoHead {meta} />

<article class="mx-auto max-w-2xl leading-relaxed">
	<h1 class="text-2xl font-semibold">{m.privacy_heading()}</h1>
	<p class="mt-3">{data.authEnabled ? m.privacy_intro_accounts() : m.privacy_intro()}</p>
	{#each sections as section (section.heading)}
		<h2 class="mt-6 text-lg font-semibold">{section.heading()}</h2>
		<p class="mt-1 text-text-2">{section.text()}</p>
		{#if section.policies}
			<p class="mt-1 text-sm text-text-2">
				{m.privacy_policies()}
				{#each section.policies as policy, i (policy.url)}
					{#if i > 0},{/if}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- sito esterno -->
					<a class="text-text underline hover:text-accent" href={policy.url} rel="noopener"
						>{policy.name}</a
					>{/each}.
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
