<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { localized } from './localized.ts';
	import { cardPath } from './results.ts';

	/**
	 * The saved searches in the account (spec fase 10 §9): link to the results, the syntax, the
	 * new-card alert, rename, delete, and the new cards found («3 nuove carte per Draghi rossi»).
	 */
	type NewCard = { oracleId: string; name: string; set: string; cn: string; lang: string };
	let {
		searches,
		renameError
	}: {
		searches: Array<{
			id: number;
			name: string;
			query: string;
			alert: boolean;
			href: string;
			newCount: number;
			newCards: NewCard[];
		}>;
		/** The search whose new name was refused. */
		renameError: number | null;
	} = $props();

	const small =
		'rounded border border-border px-2 py-1 text-xs text-text-2 hover:border-accent hover:text-accent';
</script>

{#if searches.length === 0}
	<p class="mt-1 text-sm text-text-2">{m.saved_none()}</p>
{:else}
	<p class="mt-1 text-sm text-text-2">{m.saved_alert_help()}</p>
	<ul class="mt-3 divide-y divide-border border-y border-border" data-testid="saved-searches">
		{#each searches as s (s.id)}
			<li class="py-3">
				<p class="font-medium break-words">
					<!-- eslint-disable svelte/no-navigation-without-resolve -- resolve() più la query -->
					<a
						class="hover:text-accent"
						href={`${resolve(localized('/search'))}?q=${encodeURIComponent(s.query)}`}>{s.name}</a
					>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</p>
				<p class="text-xs break-all text-text-2"><code>{s.query}</code></p>
				{#if s.newCount > 0}
					<div class="mt-2 rounded border border-accent/40 p-2 text-sm">
						<p class="font-medium">
							{s.newCount === 1
								? m.saved_new_one({ name: s.name })
								: m.saved_new_many({ count: s.newCount, name: s.name })}
						</p>
						<ul class="mt-1 flex flex-wrap gap-x-3 gap-y-1">
							{#each s.newCards as card (card.oracleId)}
								<li>
									<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() in localized -->
									<a class="text-accent hover:underline" href={resolve(localized(cardPath(card)))}
										>{card.name}</a
									>
								</li>
							{/each}
							{#if s.newCount > s.newCards.length}
								<li class="text-text-2">
									{m.saved_new_more({ count: s.newCount - s.newCards.length })}
								</li>
							{/if}
						</ul>
						<form method="POST" action="?/searchSeen" use:enhance class="mt-2">
							<input type="hidden" name="id" value={s.id} />
							<button class={small}>{m.saved_seen()}</button>
						</form>
					</div>
				{/if}
				<div class="mt-2 flex flex-wrap items-start gap-2">
					<form method="POST" action="?/searchAlert" use:enhance>
						<input type="hidden" name="id" value={s.id} />
						<input type="hidden" name="alert" value={s.alert ? 'off' : 'on'} />
						<button
							class="{small} aria-pressed:border-accent aria-pressed:text-accent"
							aria-pressed={s.alert}
							><span aria-hidden="true">{s.alert ? '●' : '○'}</span> {m.saved_alert()}</button
						>
					</form>
					<details open={renameError === s.id}>
						<summary
							class="{small} cursor-pointer list-none [&::-webkit-details-marker]:hidden"
							aria-label={m.saved_rename_label({ name: s.name })}>{m.saved_rename()}</summary
						>
						<form
							method="POST"
							action="?/searchRename"
							use:enhance
							class="mt-2 flex flex-wrap items-end gap-2"
						>
							<input type="hidden" name="id" value={s.id} />
							<label class="flex flex-col gap-1 text-xs text-text-2">
								{m.saved_name()}
								<input
									class="w-56 max-w-full rounded border border-border bg-bg px-2 py-1 text-sm text-text"
									name="name"
									maxlength="60"
									value={s.name}
									autocomplete="off"
								/>
							</label>
							<button class={small}>{m.saved_submit()}</button>
						</form>
						{#if renameError === s.id}
							<p class="mt-1 text-sm text-danger" role="alert">{m.saved_name_invalid()}</p>
						{/if}
					</details>
					<form method="POST" action="?/searchDelete" use:enhance>
						<input type="hidden" name="id" value={s.id} />
						<button class={small} aria-label={m.saved_delete_label({ name: s.name })}
							>{m.saved_delete()}</button
						>
					</form>
				</div>
			</li>
		{/each}
	</ul>
{/if}
