<script lang="ts">
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { badgeText } from './alert-bell.ts';
	import { localized } from './localized.ts';

	/** The bell in the header (spec fase 10 §7.1): to the alert centre, with the unread count. */
	let { unread }: { unread: number } = $props();
	const badge = $derived(badgeText(unread));
</script>

<a
	class="relative flex size-7 shrink-0 items-center justify-center rounded-full text-text-2 hover:text-accent sm:size-8"
	href={resolve(localized('/notifications'))}
	aria-label={unread > 0
		? unread === 1
			? m.alerts_bell_one()
			: m.alerts_bell_many({ count: unread })
		: m.alerts_bell()}
	data-testid="alert-bell"
	data-sveltekit-preload-data="off"
>
	<svg
		viewBox="0 0 24 24"
		class="size-5"
		fill="none"
		stroke="currentColor"
		stroke-width="1.8"
		aria-hidden="true"
	>
		<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16Z" stroke-linejoin="round" />
		<path d="M10 20a2 2 0 0 0 4 0" stroke-linecap="round" />
	</svg>
	{#if badge}
		<span
			class="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-accent px-1 text-center text-[10px] leading-4 font-semibold text-bg"
			aria-hidden="true">{badge}</span
		>
	{/if}
</a>
