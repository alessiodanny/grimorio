<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';

	/** Simbolo dell'espansione (SVG nero di Scryfall, invertito per il tema scuro); un segnaposto se manca. */
	let {
		uri,
		name,
		class: className = ''
	}: { uri: string | null; name: string; class?: string } = $props();
</script>

{#if uri}
	<img
		src={uri}
		alt={m.sets_icon_alt({ name })}
		loading="lazy"
		decoding="async"
		class="{className} object-contain invert"
	/>
{:else}
	<span class="{className} inline-block" aria-hidden="true"></span>
{/if}
