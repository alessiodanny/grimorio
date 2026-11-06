<script lang="ts">
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';

	import { localized } from '#lib/ui/localized.ts';

	/** Menu di chi è entrato (spec fase 4 §6.1): l'iniziale del nome al posto della foto, che non teniamo. */
	let { name }: { name: string } = $props();

	let menu: HTMLDetailsElement | undefined = $state();
	const initial = $derived([...name.trim()][0]?.toLocaleUpperCase() ?? '?');

	/** Esc chiude e torna al pulsante; un clic fuori chiude. Senza JavaScript resta un `<details>`. */
	function onkeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || !menu?.open) return;
		menu.open = false;
		menu.querySelector('summary')?.focus();
	}
	function onpointerdown(event: PointerEvent) {
		if (menu?.open && !menu.contains(event.target as Node)) menu.open = false;
	}

	const item = 'block w-full rounded px-3 py-1.5 text-left text-sm hover:bg-bg hover:text-accent';
</script>

<svelte:window {onkeydown} {onpointerdown} />

<details bind:this={menu} class="relative">
	<summary
		class="flex size-8 cursor-pointer list-none items-center justify-center rounded-full bg-surface text-sm font-semibold text-text ring-border hover:ring-1 [&::-webkit-details-marker]:hidden"
		aria-label={m.nav_user_menu({ name })}
		title={name}
	>
		{initial}
	</summary>
	<div
		class="absolute right-0 z-20 mt-2 w-48 rounded border border-border bg-surface p-1 shadow-lg"
	>
		<p class="truncate px-3 py-1.5 text-sm text-text-2">{name}</p>
		<a class={item} href={resolve(localized('/decks'))}>{m.nav_my_decks()}</a>
		<a class={item} href={resolve(localized('/collection'))}>{m.nav_collection()}</a>
		<a class={item} href={resolve(localized('/scan'))}>{m.nav_scan()}</a>
		<a class={item} href={resolve(localized('/wishlist'))}>{m.nav_wishlist()}</a>
		<a class={item} href={resolve(localized('/account'))}>{m.nav_account()}</a>
		<form method="POST" action={resolve(localized('/logout'))}>
			<button class={item}>{m.nav_logout()}</button>
		</form>
	</div>
</details>
