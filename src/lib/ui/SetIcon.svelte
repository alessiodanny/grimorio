<script lang="ts">
	/**
	 * Simbolo dell'espansione (SVG nero di Scryfall, invertito per il tema scuro); un segnaposto se manca.
	 * `alt` è il nome dell'espansione; `decorative` lo svuota quando il nome è scritto accanto all'icona.
	 */
	let {
		uri,
		name,
		decorative = false,
		class: className = ''
	}: { uri: string | null; name: string; decorative?: boolean; class?: string } = $props();
</script>

{#if uri}
	<img
		src={uri}
		alt={decorative ? '' : name}
		loading="lazy"
		decoding="async"
		class="{className} object-contain invert"
	/>
{:else}
	<span class="{className} inline-block" aria-hidden="true"></span>
{/if}
