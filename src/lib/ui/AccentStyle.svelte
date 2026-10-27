<script lang="ts">
	import { ACCENTS } from './accent.ts';
	import { useAccent } from './accent-store.svelte.ts';

	const accent = useAccent();
</script>

<svelte:head>
	<!-- Il valore viene solo dalla tabella ACCENTS, mai dall'input dell'utente. -->
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html `<style>:root { --accent: ${ACCENTS[accent.key]}; }</style>`}
</svelte:head>
