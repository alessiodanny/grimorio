<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { localized, pathOf } from '#lib/ui/localized.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const fields = $derived((form && 'fields' in form ? form.fields : undefined) ?? data.fields);
	const sent = $derived(form && 'sent' in form ? form : null);

	/**
	 * The page the visitor came from, when the address does not say it (the footer link has none, so
	 * crawlers find one address only): the previous page of a navigation in the browser, else the
	 * referrer of this site.
	 */
	let cameFrom = $state('');
	afterNavigate(({ from }) => {
		if (from?.url) {
			if (from.url.pathname !== page.url.pathname) cameFrom = pathOf(from.url);
			return;
		}
		try {
			const referrer = new URL(document.referrer);
			if (referrer.origin === location.origin) cameFrom = pathOf(referrer);
		} catch {
			// no referrer
		}
	});
	const fromPage = $derived(fields.page || cameFrom);
	const KINDS = [
		{ value: 'idea', label: m.feedback_kind_idea },
		{ value: 'problem', label: m.feedback_kind_problem },
		{ value: 'other', label: m.feedback_kind_other }
	] as const;
	const ERRORS = {
		empty: () => m.feedback_error_empty(),
		'too-long': () => m.feedback_error_too_long({ max: data.limits.message }),
		'contact-too-long': () => m.feedback_error_contact_too_long({ max: data.limits.contact }),
		limited: () => m.feedback_error_limited()
	};
	const input = 'rounded border border-border bg-bg px-3 py-1.5 text-text';
	const button =
		'rounded border border-accent bg-surface px-4 py-2 font-medium text-accent hover:bg-bg';
</script>

<svelte:head>
	<title>{m.feedback_title()} · {m.app_name()}</title>
	<meta name="description" content={m.feedback_help()} />
	<!-- a form, not content: never in the search engines -->
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

<article class="mx-auto max-w-2xl">
	{#if sent}
		<h1 class="text-2xl font-semibold">{m.feedback_thanks_title()}</h1>
		<p class="mt-2" role="status">{m.feedback_thanks()}</p>
		<p class="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm">
			{#if sent.page}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a path of this site, checked by safePage -->
				<a class="text-accent hover:underline" href={sent.page}>{m.feedback_back()}</a>
			{:else}
				<a class="text-accent hover:underline" href={resolve(localized('/'))}>{m.feedback_home()}</a
				>
			{/if}
			<a class="text-accent hover:underline" href={resolve(localized('/feedback'))}
				>{m.feedback_another()}</a
			>
		</p>
	{:else}
		<h1 class="text-2xl font-semibold">{m.feedback_title()}</h1>
		<p class="mt-2 text-sm text-text-2">{m.feedback_help()}</p>

		<form method="POST" class="mt-6 flex flex-col gap-4">
			<fieldset class="flex flex-col gap-1 text-sm">
				<legend class="mb-1">{m.feedback_kind()}</legend>
				<div class="flex flex-wrap gap-x-5 gap-y-1">
					{#each KINDS as kind (kind.value)}
						<label class="flex items-center gap-1.5">
							<input
								type="radio"
								name="kind"
								value={kind.value}
								checked={fields.kind === kind.value}
							/>
							{kind.label()}
						</label>
					{/each}
				</div>
			</fieldset>

			<label class="flex flex-col gap-1 text-sm">
				{m.feedback_message()}
				<textarea
					name="message"
					required
					rows="8"
					maxlength={data.limits.message}
					class={input}
					aria-describedby="message-hint">{fields.message}</textarea
				>
				<span id="message-hint" class="text-xs text-text-2"
					>{m.feedback_message_hint({ max: data.limits.message })}</span
				>
			</label>

			<label class="flex flex-col gap-1 text-sm">
				{m.feedback_contact()}
				<input
					name="contact"
					autocomplete="email"
					maxlength={data.limits.contact}
					class={input}
					value={fields.contact}
					aria-describedby="contact-hint"
				/>
				<span id="contact-hint" class="text-xs text-text-2">{m.feedback_contact_hint()}</span>
			</label>

			<input type="hidden" name="page" value={fromPage} />
			<!-- decoy for bots (spec fase 8 §2): hidden from people and from screen readers -->
			<div class="hidden" aria-hidden="true">
				<label>
					{m.feedback_decoy()}
					<input name="website" tabindex="-1" autocomplete="off" />
				</label>
			</div>

			{#if fromPage}
				<p class="text-xs text-text-2">{m.feedback_from({ page: fromPage })}</p>
			{/if}
			{#if data.signedIn}
				<p class="text-xs text-text-2">{m.feedback_signed_in()}</p>
			{/if}
			<p class="text-xs text-text-2">
				{m.feedback_privacy()}
				<a class="underline hover:text-accent" href={resolve(localized('/privacy'))}
					>{m.footer_privacy()}</a
				>
			</p>

			{#if form && 'error' in form && form.error}
				<p role="alert" class="text-sm">{ERRORS[form.error]()}</p>
			{/if}
			<div>
				<button class="w-full {button} sm:w-auto">{m.feedback_submit()}</button>
			</div>
		</form>
	{/if}
</article>
