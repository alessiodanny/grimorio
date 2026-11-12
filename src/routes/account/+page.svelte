<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale, localizeHref } from '#lib/paraglide/runtime.js';
	import { localized } from '#lib/ui/localized.ts';
	import PushToggle from '#lib/ui/PushToggle.svelte';
	import SavedSearches from '#lib/ui/SavedSearches.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const PROVIDER_NAMES: Record<string, string> = {
		google: 'Google',
		discord: 'Discord',
		fake: 'Fake'
	};
	const dateFormat = $derived(new Intl.DateTimeFormat(getLocale(), { dateStyle: 'long' }));
	const pageError = $derived(
		data.error === 'taken'
			? m.account_error_taken()
			: data.error === 'provider-linked'
				? m.account_error_provider_linked()
				: null
	);
	const unlinkError = $derived(
		form?.action === 'unlink'
			? form.error === 'last'
				? m.account_error_last()
				: m.account_error_not_linked()
			: null
	);
	/** `/auth/*` is not localized; back here once linked. */
	const linkHref = (provider: string) =>
		resolve('/auth/[provider]', { provider }) +
		`?next=${encodeURIComponent(localizeHref('/account'))}`;

	const button =
		'rounded border border-border bg-surface px-3 py-1.5 text-sm font-medium hover:border-accent hover:text-accent';
</script>

<svelte:head>
	<title>{m.account_title()} · {m.app_name()}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<article class="mx-auto max-w-2xl">
	<h1 class="text-2xl font-semibold">{m.account_title()}</h1>
	{#if pageError}
		<p role="alert" class="mt-4 rounded border border-border bg-surface px-3 py-2 text-sm">
			{pageError}
		</p>
	{/if}

	<section class="mt-8" aria-labelledby="name-heading">
		<h2 id="name-heading" class="text-lg font-semibold">{m.account_name_heading()}</h2>
		<p class="mt-1 text-sm text-text-2">{m.account_name_help()}</p>
		<form method="POST" action="?/rename" use:enhance class="mt-3 flex flex-wrap items-end gap-2">
			<label class="flex flex-col gap-1 text-sm">
				<span class="sr-only">{m.account_name_label()}</span>
				<input
					name="name"
					required
					minlength="2"
					maxlength="40"
					autocomplete="nickname"
					value={form?.action === 'rename' && 'name' in form ? form.name : data.displayName}
					class="w-64 rounded border border-border bg-bg px-3 py-1.5 text-text"
				/>
			</label>
			<button class={button}>{m.account_name_save()}</button>
		</form>
		{#if form?.action === 'rename'}
			<p class="mt-2 text-sm" role="status">
				{'ok' in form ? m.account_name_saved() : m.account_name_error()}
			</p>
		{/if}
	</section>

	<section class="mt-8" aria-labelledby="providers-heading">
		<h2 id="providers-heading" class="text-lg font-semibold">{m.account_providers_heading()}</h2>
		<p class="mt-1 text-sm text-text-2">{m.account_providers_help()}</p>
		<ul class="mt-3 flex flex-col gap-2">
			{#each data.linked as account (account.provider)}
				<li class="flex flex-wrap items-center gap-3">
					<span class="font-medium">{PROVIDER_NAMES[account.provider] ?? account.provider}</span>
					<span class="text-sm text-text-2">
						{m.account_linked_since({ date: dateFormat.format(new Date(account.linkedAt)) })}
					</span>
					{#if data.linked.length > 1}
						<form method="POST" action="?/unlink" use:enhance>
							<input type="hidden" name="provider" value={account.provider} />
							<button class={button}>{m.account_unlink()}</button>
						</form>
					{/if}
				</li>
			{/each}
		</ul>
		{#if unlinkError}
			<p class="mt-2 text-sm" role="alert">{unlinkError}</p>
		{:else if form?.action === 'unlink'}
			<p class="mt-2 text-sm" role="status">{m.account_unlinked()}</p>
		{/if}
		{#if data.linkable.length}
			<ul class="mt-3 flex flex-wrap gap-2">
				{#each data.linkable as provider (provider)}
					<li>
						<!-- eslint-disable svelte/no-navigation-without-resolve -- resolve() in linkHref, più la query -->
						<a class="{button} inline-block" href={linkHref(provider)} data-sveltekit-reload
							>{m.account_link({ provider: PROVIDER_NAMES[provider] ?? provider })}</a
						>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section class="mt-8" aria-labelledby="sessions-heading">
		<h2 id="sessions-heading" class="text-lg font-semibold">{m.account_sessions_heading()}</h2>
		<p class="mt-1 text-sm text-text-2">{m.account_sessions_help()}</p>
		<form method="POST" action="?/logoutAll" class="mt-3">
			<button class={button}>{m.account_logout_all()}</button>
		</form>
	</section>

	{#if data.admin}
		<p class="mt-8 flex flex-wrap gap-2">
			<a class="{button} inline-block" href={resolve(localized('/admin/stats'))}
				>{m.stats_title()}</a
			>
			<a class="{button} inline-block" href={resolve(localized('/admin/feedback'))}
				>{m.admin_feedback_title()}</a
			>
		</p>
	{/if}

	<section class="mt-8" aria-labelledby="alerts-heading">
		<h2 id="alerts-heading" class="text-lg font-semibold">{m.alerts_title()}</h2>
		<form method="POST" action="?/alerts" use:enhance class="mt-2 flex flex-col gap-2 text-sm">
			<label class="flex items-center gap-2">
				<input type="checkbox" name="wishlist" checked={data.alerts.wishlist} />
				{m.alerts_kind_wishlist()}
			</label>
			<label class="flex items-center gap-2">
				<input type="checkbox" name="searches" checked={data.alerts.searches} />
				{m.alerts_kind_searches()}
			</label>
			<div>
				<button class="{button} mt-1">{m.alerts_save()}</button>
				{#if form?.action === 'alerts' && 'ok' in form}<span class="ml-2 text-text-2" role="status"
						>{m.alerts_saved()}</span
					>{/if}
			</div>
		</form>
		{#if data.pushKey}
			<h3 class="mt-4 text-sm font-semibold">{m.push_heading()}</h3>
			<PushToggle publicKey={data.pushKey} />
		{/if}
	</section>

	<section class="mt-8" aria-labelledby="searches-heading">
		<h2 id="searches-heading" class="text-lg font-semibold">{m.saved_heading()}</h2>
		<SavedSearches
			searches={data.searches}
			renameError={form?.action === 'searchRename' && 'error' in form ? (form.id ?? null) : null}
		/>
	</section>

	<section class="mt-8" aria-labelledby="data-heading">
		<h2 id="data-heading" class="text-lg font-semibold">{m.account_data_heading()}</h2>
		<p class="mt-1 text-sm text-text-2">{m.account_data_help()}</p>
		<a
			class="{button} mt-3 inline-block"
			href={resolve(localized('/account/export'))}
			download
			data-sveltekit-reload>{m.account_export()}</a
		>
	</section>

	<section class="mt-8 rounded border border-danger/40 p-4" aria-labelledby="delete-heading">
		<h2 id="delete-heading" class="text-lg font-semibold">{m.account_delete_heading()}</h2>
		<p class="mt-1 text-sm text-text-2">{m.account_delete_help()}</p>
		<form method="POST" action="?/delete" class="mt-3 flex flex-col items-start gap-3">
			<label class="flex items-start gap-2 text-sm">
				<input type="checkbox" name="confirm" value="yes" required class="mt-0.5" />
				{m.account_delete_confirm()}
			</label>
			<button
				class="rounded border border-danger/60 px-3 py-1.5 text-sm font-medium text-danger hover:bg-danger/10"
				>{m.account_delete()}</button
			>
		</form>
		{#if form?.action === 'delete'}
			<p class="mt-2 text-sm" role="alert">{m.account_delete_error()}</p>
		{/if}
	</section>
</article>
