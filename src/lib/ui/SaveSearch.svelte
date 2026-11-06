<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { localized } from './localized.ts';

	/**
	 * «Salva ricerca» (spec fase 10 §9): the syntax of the page, already translated from natural
	 * language, with a name of up to 60 characters.
	 */
	let {
		q,
		result
	}: {
		q: string;
		result: { save: 'ok' | 'invalid' | 'name' | 'limit'; max?: number } | null;
	} = $props();

	const message = $derived(
		!result
			? null
			: result.save === 'invalid'
				? m.saved_invalid()
				: result.save === 'name'
					? m.saved_name_long()
					: result.save === 'limit'
						? m.saved_limit({ max: result.max ?? 20 })
						: null
	);
	const small =
		'rounded border border-border px-2 py-1 text-xs text-text-2 hover:border-accent hover:text-accent';
</script>

<details class="mt-3" open={!!result}>
	<summary class="{small} inline-block cursor-pointer list-none [&::-webkit-details-marker]:hidden"
		>{m.saved_save()}</summary
	>
	{#if result?.save === 'ok'}
		<p class="mt-2 text-sm" role="status">
			{m.saved_done()}
			<a class="text-accent hover:underline" href={resolve(localized('/account'))}
				>{m.saved_open_account()}</a
			>
		</p>
	{:else}
		<!-- the query stays in the URL: the page comes back with the same results -->
		<form
			method="POST"
			action={`?q=${encodeURIComponent(q)}&/save`}
			use:enhance
			class="mt-2 flex flex-wrap items-end gap-2"
		>
			<input type="hidden" name="q" value={q} />
			<label class="flex flex-col gap-1 text-xs text-text-2">
				{m.saved_name()}
				<input
					class="w-64 max-w-full rounded border border-border bg-bg px-2 py-1 text-sm text-text"
					name="name"
					maxlength="60"
					placeholder={q.slice(0, 60)}
					autocomplete="off"
				/>
			</label>
			<button class={small}>{m.saved_submit()}</button>
		</form>
		{#if message}<p class="mt-2 text-sm text-danger" role="alert">{message}</p>{/if}
	{/if}
</details>
