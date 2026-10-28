<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import { formatName } from '#lib/deck/format-names.ts';
	import type { Board } from '#lib/deck/types.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const BOARD_LABELS: Record<Board, () => string> = {
		commander: m.board_commander,
		main: m.board_main,
		side: m.board_side,
		maybe: m.board_maybe
	};
	const ERRORS = {
		name: m.import_name_error,
		format: m.import_name_error,
		'too-long': m.import_too_long,
		loading: m.decks_loading,
		nothing: m.import_nothing,
		'rate-limited': m.import_rate_limited,
		limit: () => m.decks_limit({ max: data.max })
	};
	const fields = $derived(form?.fields ?? { name: '', format: '', text: '' });
	const preview = $derived(form && 'preview' in form ? form.preview : null);
	const PLACEHOLDER = '4 Lightning Bolt\n20 Mountain\n\nSideboard\n2 Smash to Smithereens';
	const input = 'rounded border border-border bg-bg px-3 py-1.5 text-text';
	const button =
		'rounded border border-border bg-surface px-3 py-1.5 text-sm font-medium hover:border-accent hover:text-accent';
</script>

<svelte:head>
	<title>{m.import_title()} · {m.app_name()}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<article class="mx-auto max-w-3xl">
	<h1 class="text-2xl font-semibold">{m.import_title()}</h1>
	<p class="mt-2 text-sm text-text-2">{m.import_help()}</p>

	<form method="POST" class="mt-6 flex flex-col gap-4">
		<div class="flex flex-wrap gap-4">
			<label class="flex flex-1 flex-col gap-1 text-sm">
				{m.import_name()}
				<input name="name" required maxlength="100" value={fields.name} class={input} />
			</label>
			<label class="flex flex-col gap-1 text-sm">
				{m.import_format()}
				<select name="format" class={input} value={fields.format}>
					<option value="">{m.decks_no_format()}</option>
					{#each data.formats as format (format)}
						<option value={format}>{formatName(format)}</option>
					{/each}
				</select>
			</label>
		</div>
		<label class="flex flex-col gap-1 text-sm">
			{m.import_text()}
			<textarea
				name="text"
				required
				rows="16"
				spellcheck="false"
				class="{input} font-mono text-sm"
				placeholder={PLACEHOLDER}>{fields.text}</textarea
			>
		</label>
		<div class="flex gap-3">
			<button class={button} formaction="?/preview">{m.import_preview()}</button>
			<button class="{button} border-accent text-accent" formaction="?/create"
				>{m.import_create()}</button
			>
		</div>
	</form>

	{#if form?.error}
		<p role="alert" class="mt-4 text-sm">{ERRORS[form.error]()}</p>
	{/if}

	{#if preview}
		<section class="mt-6" aria-live="polite">
			<h2 class="text-lg font-semibold">{m.import_recognized()}</h2>
			<ul class="mt-1 text-sm">
				{#each Object.entries(preview.counts) as [board, count] (board)}
					{#if count}
						<li>{m.import_board_count({ board: BOARD_LABELS[board as Board](), count })}</li>
					{/if}
				{/each}
			</ul>
			{#if preview.unresolved.length || preview.errors.length || preview.warnings.length}
				<h2 class="mt-4 text-lg font-semibold">{m.import_problems()}</h2>
				<ul class="mt-1 list-disc pl-5 text-sm text-text-2">
					{#each preview.errors as e (e.line)}
						<li>
							{e.code === 'quantity'
								? m.import_error_quantity({ line: e.line, raw: e.raw })
								: m.import_error_syntax({ line: e.line, raw: e.raw })}
						</li>
					{/each}
					{#each preview.unresolved as u (u.line)}
						<li>{m.import_unresolved({ line: u.line, raw: u.raw })}</li>
					{/each}
					{#each preview.warnings as w, i (i)}
						<li>
							{w.code === 'ambiguous'
								? m.import_warning_ambiguous({ line: w.line, name: w.name })
								: m.import_warning_printing({ line: w.line, name: w.name })}
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{/if}
</article>
