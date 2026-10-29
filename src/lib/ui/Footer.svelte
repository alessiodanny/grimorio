<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import * as m from '#lib/paraglide/messages.js';

	import { localized, pathOf } from '#lib/ui/localized.ts';

	/** Apre l'elenco delle scorciatoie da tastiera. */
	let { onshortcuts }: { onshortcuts: () => void } = $props();

	const SCRYFALL_URL = 'https://scryfall.com';
	const CARDMARKET_URL = 'https://www.cardmarket.com';
	const CARDTRADER_URL = 'https://www.cardtrader.com';
	/** fase 8: la pagina delle proposte sa da dove si arriva. */
	const feedbackHref = $derived(
		`${resolve(localized('/feedback'))}?from=${encodeURIComponent(pathOf(page.url))}`
	);
	const FAN_CONTENT_POLICY_URL = 'https://company.wizards.com/en/legal/fancontentpolicy';
</script>

<footer class="border-t border-border px-4 py-6 text-sm text-text-2">
	<div class="mx-auto flex max-w-6xl flex-col gap-2">
		<p>
			{m.footer_data_credit()}
			<a class="text-text underline hover:text-accent" href={SCRYFALL_URL} rel="noopener"
				>Scryfall</a
			>. {m.footer_prices_credit()}
			<a class="text-text underline hover:text-accent" href={CARDMARKET_URL} rel="noopener"
				>Cardmarket</a
			>
			{m.footer_and()}
			<a class="text-text underline hover:text-accent" href={CARDTRADER_URL} rel="noopener"
				>CardTrader</a
			>.
		</p>
		<p>
			{m.footer_fan_before()}
			<a class="text-text underline hover:text-accent" href={FAN_CONTENT_POLICY_URL} rel="noopener"
				>{m.footer_fan_policy()}</a
			>{m.footer_fan_after()}
		</p>
		<p class="flex flex-wrap gap-x-4 gap-y-1">
			<a class="text-text underline hover:text-accent" href={resolve(localized('/privacy'))}
				>{m.footer_privacy()}</a
			>
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() in feedbackHref, più la query -->
			<a class="text-text underline hover:text-accent" href={feedbackHref}>{m.footer_feedback()}</a>
			<!-- La tastiera non serve sui telefoni: il pulsante c'è solo da tablet in su. -->
			<button
				type="button"
				class="hidden text-text underline hover:text-accent sm:inline"
				onclick={onshortcuts}>{m.keys_open()} <kbd class="font-mono">?</kbd></button
			>
		</p>
	</div>
</footer>
