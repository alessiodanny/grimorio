<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
</script>

<svelte:head>
	<title>{m.home_title()}</title>
</svelte:head>

<h1 class="text-3xl font-semibold">{m.home_title()}</h1>
<p class="mt-2 text-text-2">{m.home_tagline()}</p>
