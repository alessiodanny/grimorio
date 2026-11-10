<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { localized } from '#lib/ui/localized.ts';
	import { cardPath } from '#lib/ui/results.ts';
	import type { PageProps } from './$types';

	/** The alert centre (spec fase 10 §7.1). */
	let { data }: PageProps = $props();

	// the alerts are read now: the bell of every page follows (fase 10 §7.1)
	onMount(() => void invalidate('app:alerts'));

	const money = $derived(
		new Intl.NumberFormat(getLocale(), { style: 'currency', currency: 'EUR' })
	);
	const when = $derived(
		new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'short' })
	);
	const link = 'text-sm text-accent hover:underline';
</script>

<svelte:head>
	<title>{m.alerts_title()} · {m.app_name()}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<article class="mx-auto max-w-3xl">
	<h1 class="text-2xl font-semibold">{m.alerts_title()}</h1>
	{#if data.alerts.length === 0}
		<p class="mt-4 text-text-2">{m.alerts_none()}</p>
	{:else}
		<ul class="mt-4 divide-y divide-border border-y border-border" data-testid="alerts">
			{#each data.alerts as alert (alert.id)}
				{@const p = alert.payload}
				<li class="py-3">
					<p class="flex flex-wrap items-baseline gap-x-2 text-xs text-text-2">
						<time datetime={alert.createdAt}>{when.format(new Date(alert.createdAt))}</time>
						{#if alert.unread}<span class="font-semibold text-accent">{m.alerts_new()}</span>{/if}
					</p>
					{#if p.kind === 'wishlist'}
						<p class="mt-1 font-medium">
							{m.alerts_wishlist({ name: p.name, price: money.format(p.priceCents / 100) })}
						</p>
						<a class={link} href={resolve(localized('/wishlist'))}>{m.alerts_wishlist_open()}</a>
					{:else}
						<p class="mt-1 font-medium">
							{p.count === 1
								? m.saved_new_one({ name: p.name })
								: m.saved_new_many({ count: p.count, name: p.name })}
						</p>
						{#if p.cards.length}
							<ul class="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm">
								{#each p.cards as card (card.oracleId)}
									<li>
										<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() in localized -->
										<a class="hover:text-accent" href={resolve(localized(cardPath(card)))}
											>{card.name}</a
										>
									</li>
								{/each}
							</ul>
						{/if}
						<!-- eslint-disable svelte/no-navigation-without-resolve -- resolve() più l'ancora -->
						<a class={link} href={`${resolve(localized('/account'))}#searches-heading`}
							>{m.alerts_search_open()}</a
						>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
	<p class="mt-4 text-xs text-text-2">
		{m.alerts_keep()}
		<!-- eslint-disable svelte/no-navigation-without-resolve -- resolve() più l'ancora -->
		<a class="underline hover:text-accent" href={`${resolve(localized('/account'))}#alerts-heading`}
			>{m.alerts_settings()}</a
		>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</p>
</article>
