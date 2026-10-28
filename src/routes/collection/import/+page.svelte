<script lang="ts">
	import { enhance } from '$app/forms';
	import * as m from '#lib/paraglide/messages.js';
	import type { FileFormat } from '#lib/collection/types.ts';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();

	const FORMATS: Record<FileFormat, string> = {
		tapped: 'Tapped',
		manabox: 'ManaBox',
		moxfield: 'Moxfield',
		archidekt: 'Archidekt',
		deckbox: 'Deckbox',
		dragonshield: 'Dragon Shield',
		generic: 'CSV',
		headerless: m.collection_format_headerless(),
		text: m.collection_format_text()
	};
	const outcome = $derived(form && 'outcome' in form ? form.outcome : null);
	const preview = $derived(
		outcome && (outcome.status === 'preview' || outcome.status === 'saved') ? outcome.preview : null
	);
	const problem = $derived.by(() => {
		if (!form || !('problem' in form)) return null;
		switch (form.problem) {
			case 'no-file':
				return m.collection_import_problem_no_file();
			case 'too-large':
				return m.collection_import_problem_too_large();
			case 'columns':
				return m.collection_import_problem_columns({
					columns: outcome && 'columns' in outcome ? outcome.columns.join(', ') : ''
				});
			case 'empty':
				return m.collection_import_problem_empty();
			case 'limit':
				return m.collection_import_problem_limit();
			case 'rate-limited':
				return m.collection_import_problem_rate();
			default:
				return m.collection_import_problem_loading();
		}
	});
	const WARNINGS = {
		lang: m.collection_import_warning_lang,
		condition: m.collection_import_warning_condition,
		finish: m.collection_import_warning_finish,
		'printing-guessed': m.collection_import_warning_guessed,
		'finish-unavailable': m.collection_import_warning_unavailable
	};
	const ERRORS = {
		quantity: m.collection_import_error_quantity,
		'no-card': m.collection_import_error_card,
		syntax: m.collection_import_error_card,
		'not-found': m.collection_import_error_found
	};
	const button =
		'rounded border border-border bg-surface px-3 py-1.5 text-sm font-medium hover:border-accent hover:text-accent';
</script>

<svelte:head>
	<title>{m.collection_import_title()} · {m.app_name()}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<article class="mx-auto max-w-3xl">
	<h1 class="text-2xl font-semibold">{m.collection_import_title()}</h1>
	<p class="mt-2 text-sm text-text-2">{m.collection_import_help()}</p>

	<!-- `reset: false`: dopo l'anteprima il file resta scelto, e "Importa" lo manda di nuovo. -->
	<form
		method="POST"
		enctype="multipart/form-data"
		class="mt-6 flex flex-col gap-4"
		use:enhance={() =>
			({ update }) =>
				update({ reset: false })}
	>
		<label class="flex flex-col gap-1 text-sm">
			{m.collection_import_file()}
			<input
				type="file"
				name="file"
				accept=".csv,.txt,text/csv,text/plain"
				required
				class="text-sm"
			/>
		</label>
		<fieldset class="flex flex-col gap-1 text-sm">
			<label class="flex items-center gap-2"
				><input type="radio" name="mode" value="add" checked /> {m.collection_import_add()}</label
			>
			<label class="flex items-center gap-2"
				><input type="radio" name="mode" value="replace" /> {m.collection_import_replace()}</label
			>
		</fieldset>
		<div class="flex gap-3">
			<button class={button} formaction="?/preview">{m.collection_import_preview()}</button>
			<button class="{button} border-accent text-accent" formaction="?/import"
				>{m.collection_import_save()}</button
			>
		</div>
	</form>

	{#if problem}
		<p role="alert" class="mt-4 text-sm">{problem}</p>
	{/if}

	{#if preview}
		<section class="mt-6" aria-live="polite">
			<p>{m.collection_import_format({ format: FORMATS[preview.format] })}</p>
			<p class="mt-1 font-semibold">
				{m.collection_import_summary({ rows: preview.rows, copies: preview.copies })}
			</p>
			{#if preview.errors.length || preview.warnings.length}
				<h2 class="mt-4 text-lg font-semibold">{m.import_problems()}</h2>
				<ul class="mt-1 list-disc pl-5 text-sm text-text-2">
					{#each preview.errors as e, i (i)}
						<li>{ERRORS[e.code]({ line: e.line })}</li>
					{/each}
					{#each preview.warnings as w, i (i)}
						<li>{WARNINGS[w.code]({ line: w.line })}</li>
					{/each}
				</ul>
			{/if}
		</section>
	{/if}
</article>
