<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import BuyResult from '#lib/ui/BuyResult.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const fields = $derived(form?.fields ?? data.fields);
	const outcome = $derived(form?.outcome ?? null);
	const languageNames = $derived(new Intl.DisplayNames([getLocale()], { type: 'language' }));
	const regionNames = $derived(new Intl.DisplayNames([getLocale()], { type: 'region' }));
	/** Scryfall codes that are not BCP 47. */
	const BCP47: Record<string, string> = { zhs: 'zh-Hans', zht: 'zh-Hant' };
	const CONDITIONS = ['Near Mint', 'Slightly Played', 'Moderately Played', 'Played', 'Poor'];
	const PLACEHOLDER = '4 Lightning Bolt\n1 Sol Ring\n2 Counterspell';
	const ERRORS = {
		empty: m.buy_error_empty,
		'too-long': m.buy_error_too_long,
		'too-many': () => m.buy_error_too_many(data.limits),
		limited: m.buy_error_limited,
		loading: m.buy_error_loading,
		'no-offers': m.buy_error_no_offers
	};
	const input = 'rounded border border-border bg-bg px-3 py-1.5 text-text';
	const label = 'flex flex-col gap-1 text-sm';
</script>

<svelte:head>
	<title>{m.buy_title()} · {m.app_name()}</title>
	<meta name="description" content={m.buy_help()} />
</svelte:head>

<article class="mx-auto max-w-3xl">
	<h1 class="text-2xl font-semibold">{m.buy_title()}</h1>
	<p class="mt-2 text-sm text-text-2">{m.buy_help()}</p>
	{#if data.deck}
		<p class="mt-2 text-sm">
			{data.deck.missingOnly
				? m.buy_from_deck_missing({ name: data.deck.name })
				: m.buy_from_deck({ name: data.deck.name })}
		</p>
	{:else if data.wishlist}
		<p class="mt-2 text-sm">{m.buy_from_wishlist()}</p>
	{/if}

	<form method="POST" class="mt-6 flex flex-col gap-4">
		<label class={label}>
			{m.buy_list()}
			<textarea
				name="text"
				required
				rows="10"
				spellcheck="false"
				class="{input} font-mono text-sm"
				placeholder={PLACEHOLDER}>{fields.text}</textarea
			>
		</label>

		<fieldset class="flex flex-col gap-1 text-sm">
			<legend class="mb-1">{m.buy_langs()}</legend>
			<div class="flex flex-wrap gap-x-4 gap-y-1">
				{#each data.langs as lang (lang)}
					<label class="flex items-center gap-1.5">
						<input
							type="checkbox"
							name="langs"
							value={lang}
							checked={fields.langs.includes(lang)}
						/>
						{languageNames.of(BCP47[lang] ?? lang)}
					</label>
				{/each}
			</div>
		</fieldset>

		<div class="grid gap-4 sm:grid-cols-2">
			<label class={label}>
				{m.buy_condition()}
				<select name="condition" class={input} value={String(fields.condition)}>
					{#each CONDITIONS as name, i (name)}
						<option value={String(i + 1)}>{name}</option>
					{/each}
				</select>
			</label>
			<label class={label}>
				{m.buy_foil()}
				<select name="foil" class={input} value={fields.foil}>
					<option value="no">{m.buy_foil_no()}</option>
					<option value="any">{m.buy_foil_any()}</option>
					<option value="only">{m.buy_foil_only()}</option>
				</select>
			</label>
			<label class={label}>
				{m.buy_country()}
				<select name="country" class={input} value={fields.country}>
					<option value="">{m.buy_country_all()}</option>
					{#each data.countries as country (country)}
						<option value={country}>{regionNames.of(country)}</option>
					{/each}
				</select>
			</label>
			<label class={label}>
				{m.buy_budget()}
				<input
					name="budget"
					inputmode="decimal"
					autocomplete="off"
					class={input}
					value={fields.budget}
				/>
			</label>
		</div>
		<label class="flex items-center gap-2 text-sm">
			<input type="checkbox" name="tracked" checked={fields.tracked} />
			{m.buy_tracked()}
		</label>

		<div>
			<button
				class="w-full rounded border border-accent bg-surface px-4 py-2 font-medium text-accent hover:bg-bg sm:w-auto"
				>{m.buy_submit()}</button
			>
		</div>
	</form>

	{#if outcome && outcome.status !== 'ok'}
		<p role="alert" class="mt-6 text-sm">{ERRORS[outcome.status]()}</p>
	{/if}
	{#if outcome && (outcome.status === 'ok' || outcome.status === 'empty') && outcome.unresolved.length}
		<section class="mt-6">
			<h2 class="text-lg font-semibold">{m.buy_unresolved_title()}</h2>
			<ul class="mt-1 list-disc pl-5 text-sm text-text-2">
				{#each outcome.unresolved as name, i (i)}
					<li>{name}</li>
				{/each}
			</ul>
		</section>
	{/if}
	{#if outcome?.status === 'ok'}
		<BuyResult result={outcome.result} />
	{/if}
</article>
