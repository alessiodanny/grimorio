<script lang="ts">
	import { resolve } from '$app/paths';
	import type { Path } from '$app/types';
	import * as m from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const PROVIDER_NAMES = { google: 'Google', discord: 'Discord', fake: 'Fake' } as const;
	const ERRORS = {
		denied: m.login_error_denied,
		state: m.login_error_state,
		failed: m.login_error_failed
	};

	/** `/auth/*` is not localized: the provider sends back to a fixed URL. */
	const authHref = (provider: keyof typeof PROVIDER_NAMES) =>
		resolve('/auth/[provider]', { provider }) +
		(data.next ? `?next=${encodeURIComponent(data.next)}` : '');
</script>

<svelte:head>
	<title>{m.login_title()} · {m.app_name()}</title>
	<meta name="description" content={m.login_description()} />
	<meta name="robots" content="noindex" />
</svelte:head>

<section class="mx-auto mt-6 max-w-sm">
	<h1 class="text-2xl font-semibold">{m.login_title()}</h1>
	<p class="mt-2 text-text-2">{m.login_intro()}</p>
	{#if data.error}
		<p role="alert" class="mt-4 rounded border border-border bg-surface px-3 py-2 text-sm">
			{ERRORS[data.error]()}
		</p>
	{/if}
	<ul class="mt-6 flex flex-col gap-3">
		{#each data.providers as provider (provider)}
			<li>
				<!-- eslint-disable svelte/no-navigation-without-resolve -- resolve() in authHref, più la query -->
				<a
					class="block rounded border border-border bg-surface px-4 py-2.5 text-center font-medium hover:border-accent hover:text-accent"
					href={authHref(provider)}
					rel="nofollow"
					data-sveltekit-reload>{m.login_with({ provider: PROVIDER_NAMES[provider] })}</a
				>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</li>
		{/each}
	</ul>
	<p class="mt-6 text-sm text-text-2">
		{m.login_privacy()}
		<a
			class="text-text underline hover:text-accent"
			href={resolve(localizeHref('/privacy') as Path)}>{m.login_privacy_link()}</a
		>.
	</p>
</section>
