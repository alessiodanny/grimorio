<script lang="ts">
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { localized } from '#lib/ui/localized.ts';
	import type { PageProps } from './$types';

	/** The owner's page (spec fase 8 §5): site numbers, then the suggestions with their actions. */
	let { data }: PageProps = $props();

	const dateFormat = $derived(
		new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'short' })
	);
	const KIND = {
		idea: m.feedback_kind_idea,
		problem: m.feedback_kind_problem,
		other: m.feedback_kind_other
	};
	const STATUS = { new: m.admin_status_new, read: m.admin_status_read, done: m.admin_status_done };
	const numbers = $derived([
		{ label: m.admin_numbers_users(), value: data.numbers.users },
		{ label: m.admin_numbers_decks(), value: data.numbers.decks },
		{ label: m.admin_numbers_collections(), value: data.numbers.collections },
		{ label: m.admin_numbers_new(), value: data.numbers.newFeedback }
	]);
	const base = $derived(resolve(localized('/admin/feedback')));
	const tab =
		'rounded px-2 py-1 text-sm aria-[current=page]:bg-surface aria-[current=page]:text-text text-text-2';
	const small =
		'rounded border border-border bg-surface px-2 py-1 text-xs hover:border-accent hover:text-accent';
</script>

<svelte:head>
	<title>{m.admin_feedback_title()} · {m.app_name()}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<article class="mx-auto max-w-3xl">
	<h1 class="text-2xl font-semibold">{m.admin_feedback_title()}</h1>
	<p class="mt-1 text-sm">
		<a class="text-accent hover:underline" href={resolve(localized('/admin/stats'))}
			>{m.stats_title()} →</a
		>
	</p>

	<dl class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
		{#each numbers as n (n.label)}
			<div class="rounded-lg border border-border p-3">
				<dt class="text-xs text-text-2">{n.label}</dt>
				<dd class="text-2xl font-semibold tabular-nums">{n.value}</dd>
			</div>
		{/each}
	</dl>

	<nav class="mt-6 flex gap-1" aria-label={m.admin_show_label()}>
		<a class={tab} href={base} aria-current={data.which === 'new' ? 'page' : undefined}
			>{m.admin_show_new()}</a
		>
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() in base, più la query -->
		<a class={tab} href="{base}?show=all" aria-current={data.which === 'all' ? 'page' : undefined}
			>{m.admin_show_all()}</a
		>
	</nav>

	{#if data.items.length === 0}
		<p class="mt-4 text-sm text-text-2">{m.admin_none()}</p>
	{/if}
	<ul class="mt-4 flex flex-col gap-3">
		{#each data.items as item (item.id)}
			<li class="rounded-lg border border-border p-4" data-testid="feedback-item">
				<p class="flex flex-wrap gap-x-2 text-xs text-text-2">
					<span>{dateFormat.format(new Date(item.createdAt))}</span>
					<span>· {KIND[item.kind]()}</span>
					<span>· {STATUS[item.status]()}</span>
					<span>· {item.locale.toUpperCase()}</span>
					<span>· {item.user ?? m.admin_anonymous()}</span>
				</p>
				<p class="mt-2 text-sm break-words whitespace-pre-wrap">{item.message}</p>
				{#if item.contact || item.page}
					<p class="mt-2 flex flex-wrap gap-x-4 text-xs text-text-2">
						{#if item.contact}<span class="break-all"
								>{m.admin_contact({ contact: item.contact })}</span
							>{/if}
						{#if item.page}
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a path of this site, checked when stored -->
							<a class="break-all underline hover:text-accent" href={item.page}
								>{m.admin_from({ page: item.page })}</a
							>
						{/if}
					</p>
				{/if}
				<div class="mt-3 flex flex-wrap gap-2">
					{#each [{ status: 'read', label: m.admin_mark_read }, { status: 'done', label: m.admin_mark_done }, { status: 'new', label: m.admin_mark_new }] as action (action.status)}
						{#if item.status !== action.status}
							<form method="POST" action="?/status">
								<input type="hidden" name="id" value={item.id} />
								<input type="hidden" name="status" value={action.status} />
								<button class={small}>{action.label()}</button>
							</form>
						{/if}
					{/each}
					<form method="POST" action="?/delete">
						<input type="hidden" name="id" value={item.id} />
						<button class="{small} hover:border-danger hover:text-danger">{m.admin_delete()}</button
						>
					</form>
				</div>
			</li>
		{/each}
	</ul>
</article>
