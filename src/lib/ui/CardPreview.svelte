<script lang="ts">
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import ManaCost from './ManaCost.svelte';
	import RulesText from './RulesText.svelte';
	import { powerToughness, type LegalStatus, type ResultRow } from './results.ts';

	let { row, href }: { row: ResultRow; href: string } = $props();

	const legalLabel: Record<LegalStatus, () => string> = {
		legal: m.legal_legal,
		not_legal: m.legal_not_legal,
		restricted: m.legal_restricted,
		banned: m.legal_banned
	};
	const legalClass: Record<LegalStatus, string> = {
		legal: 'border-[#4f7a3a] text-[#a8d08d]',
		restricted: 'border-[#b08a2e] text-[#e5c07b]',
		banned: 'border-[#a24848] text-[#ff8a80]',
		not_legal: 'border-border text-text-2'
	};

	const money = (value: number | null, currency: 'EUR' | 'USD') =>
		value === null
			? '–'
			: new Intl.NumberFormat(getLocale(), { style: 'currency', currency }).format(value);
	const pt = $derived(powerToughness(row));
	const printed = $derived(row.preview.printed);
</script>

<article class="space-y-4">
	<div class="mx-auto aspect-[488/680] w-full max-w-72 overflow-hidden rounded-[4.5%] bg-surface">
		{#if row.image}
			<img
				src={row.image.normal}
				alt={row.displayName}
				width="488"
				height="680"
				class="size-full object-cover"
			/>
		{:else}
			<div class="flex size-full items-center justify-center p-4 text-center text-text-2">
				{m.preview_no_image()}
			</div>
		{/if}
	</div>

	<header>
		<h2 class="flex flex-wrap items-baseline justify-between gap-x-3 text-lg font-semibold">
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- `href` arriva già risolto dalla pagina -->
			<a class="hover:text-accent" {href} title={m.preview_open()}>{row.displayName}</a>
			<ManaCost cost={row.manaCost} />
		</h2>
		{#if row.displayName !== row.name}
			<p class="text-sm text-text-2">{row.name}</p>
		{/if}
		<p class="text-sm text-text-2">
			{row.typeLine}{#if pt}<span class="ml-2 text-text">{pt}</span>{/if}
		</p>
	</header>

	<section aria-label={m.preview_oracle()} class="space-y-2 text-sm leading-relaxed">
		{#each row.preview.faces as face, i (i)}
			{#if face.text}
				<RulesText text={face.text} />
			{/if}
		{/each}
	</section>

	{#if printed?.text}
		<section
			aria-label={m.preview_printed({ lang: printed.lang.toUpperCase() })}
			class="border-l-2 border-accent pl-3 text-sm leading-relaxed"
		>
			<p class="mb-1 text-xs text-text-2 uppercase">
				{m.preview_printed({ lang: printed.lang.toUpperCase() })}
			</p>
			<RulesText text={printed.text} />
		</section>
	{/if}

	<dl class="flex gap-6 text-sm">
		<div>
			<dt class="text-xs text-text-2 uppercase">{m.preview_prices()} EUR</dt>
			<dd class="tabular-nums">{money(row.eur, 'EUR')}</dd>
		</div>
		<div>
			<dt class="text-xs text-text-2 uppercase">{m.preview_prices()} USD</dt>
			<dd class="tabular-nums">{money(row.usd, 'USD')}</dd>
		</div>
	</dl>
	{#if row.cm !== null || row.ct !== null}
		<!-- CardTrader è il minimo nella lingua della stampa mostrata (spec fase 2 §7.2). -->
		<p class="text-sm tabular-nums" data-testid="preview-shops">
			{#if row.cm !== null}Cardmarket {m.preview_from()} {money(row.cm, 'EUR')}{/if}
			{#if row.cm !== null && row.ct !== null}<span class="text-text-2"> · </span>{/if}
			{#if row.ct !== null}CardTrader {m.preview_from()} {money(row.ct, 'EUR')}{/if}
		</p>
	{/if}

	<section aria-label={m.preview_legalities()}>
		<ul class="flex flex-wrap gap-1.5 text-xs">
			{#each row.preview.legalities as { format, status } (format)}
				<li class="rounded-full border px-2 py-0.5 {legalClass[status]}">
					<span class="capitalize">{format}</span>
					<span class="sr-only">: {legalLabel[status]()}</span>
					<span aria-hidden="true" class="opacity-70">· {legalLabel[status]()}</span>
				</li>
			{/each}
		</ul>
	</section>
</article>
