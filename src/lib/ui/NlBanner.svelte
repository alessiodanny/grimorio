<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import type { NlBanner } from '#lib/server/pages/nl-banner.ts';

	/** Frase tradotta, query eseguita e spiegazione (spec fase 3 §8); `onedit` passa alla sintassi. */
	let { banner, onedit }: { banner: NlBanner; onedit: () => void } = $props();
</script>

<section
	aria-label={m.nl_banner_label()}
	class="rounded-lg border border-border bg-surface px-4 py-3 text-sm"
	data-testid="nl-banner"
>
	<p class="text-text-2">
		{m.nl_banner_phrase()} <q class="text-text">{banner.phrase}</q>
	</p>
	<p class="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
		<span class="text-text-2">{m.nl_banner_query()}</span>
		<code class="font-mono text-text">{banner.query}</code>
		<button type="button" class="text-accent underline underline-offset-2" onclick={onedit}
			>{m.nl_banner_edit()}</button
		>
	</p>
	{#if banner.explanation}
		<p class="mt-1 text-text-2">{banner.explanation}</p>
	{/if}
</section>
