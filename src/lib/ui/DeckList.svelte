<script lang="ts" generics="E extends DeckEntry">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { groupDeck, type GroupKey } from '#lib/deck/groups.ts';
	import { isBasicLand } from '#lib/deck/missing.ts';
	import type { Board, DeckEntry } from '#lib/deck/types.ts';
	import { localized } from './localized.ts';
	import ManaCost from './ManaCost.svelte';
	import TrendBadge from './TrendBadge.svelte';
	import { previewTop } from './hover-preview.ts';
	import { cardPath, smallImage } from './results.ts';

	/**
	 * Le carte di un deck per riquadro e tipo (fase 4 §6.4), a righe o a immagini. `actions` aggiunge
	 * controlli a ogni riga (l'editor); senza, la lista è in sola lettura.
	 */
	let {
		entries,
		view = 'list',
		columns = true,
		owned = null,
		actions
	}: {
		entries: E[];
		view?: 'list' | 'images';
		/** Due colonne da `sm` in su; l'editor ne usa una, perché ogni riga ha i suoi controlli. */
		columns?: boolean;
		/** Copie possedute per carta (fase 4 §7.4): segna le righe di cui non bastano. */
		owned?: Record<string, number> | null;
		actions?: Snippet<[E]>;
	} = $props();

	const BOARD_LABELS: Record<Board, () => string> = {
		commander: m.board_commander,
		main: m.board_main,
		side: m.board_side,
		maybe: m.board_maybe
	};
	const GROUP_LABELS: Record<GroupKey, () => string> = {
		creature: m.type_creature,
		planeswalker: m.type_planeswalker,
		battle: m.type_battle,
		artifact: m.type_artifact,
		enchantment: m.type_enchantment,
		instant: m.type_instant,
		sorcery: m.type_sorcery,
		land: m.type_land,
		other: m.type_other
	};
	const boards = $derived(groupDeck(entries));
	/** Copie richieste per carta da mazzo, comandante e sideboard (come le carte mancanti). */
	const needed = $derived.by(() => {
		const map: Record<string, number> = {};
		for (const e of entries)
			if (e.board !== 'maybe' && e.card)
				map[e.card.oracleId] = (map[e.card.oracleId] ?? 0) + e.quantity;
		return map;
	});
	const short = (e: E) =>
		!!owned &&
		!!e.card &&
		!isBasicLand(e.card) &&
		(owned[e.card.oracleId] ?? 0) < (needed[e.card.oracleId] ?? 0);
	const euro = $derived(new Intl.NumberFormat(getLocale(), { style: 'currency', currency: 'EUR' }));

	/**
	 * Anteprima al passaggio del mouse: una sola immagine fissa, fuori dalle colonne. Assoluta dentro la
	 * riga, nelle colonne CSS il browser la spezzava come il resto e, sull'ultima riga di una colonna,
	 * ribilanciava le colonne e allungava la lista. Vicino al fondo dello schermo si apre verso l'alto.
	 */
	const PREVIEW_LEFT = 40;
	let preview = $state<{ src: string; top: number; left: number } | null>(null);
	function showPreview(event: PointerEvent, image: string | null | undefined) {
		if (event.pointerType !== 'mouse' || !image) return;
		const row = (event.currentTarget as HTMLElement).getBoundingClientRect();
		preview = {
			src: smallImage(image),
			top: previewTop(row, innerHeight),
			left: row.left + PREVIEW_LEFT
		};
	}
	const hidePreview = () => (preview = null);
	const href = (e: E) => (e.card?.printing ? resolve(localized(cardPath(e.card.printing))) : null);
</script>

{#each boards as board (board.board)}
	<section class="mt-6 first:mt-0" aria-label={BOARD_LABELS[board.board]()}>
		<h2 class="border-b border-border pb-1 text-lg font-semibold">
			{BOARD_LABELS[board.board]()}
			<span class="text-sm font-normal text-text-2">({board.count})</span>
		</h2>
		{#if view === 'list'}
			<div class="mt-2 gap-x-8" class:sm:columns-2={columns}>
				{#each board.groups as group (group.key)}
					<div class="mb-4 break-inside-avoid">
						<h3 class="text-sm font-semibold text-text-2">
							{GROUP_LABELS[group.key]()} ({group.count})
						</h3>
						<ul class="mt-1">
							{#each group.rows as row (row.board + row.cardName)}
								{@const link = href(row)}
								<li
									class="flex items-center gap-2 py-0.5 text-sm"
									onpointerenter={(e) => showPreview(e, row.card?.image)}
									onpointerleave={hidePreview}
								>
									<span class="w-7 shrink-0 text-right text-text-2 tabular-nums"
										>{row.quantity}</span
									>
									{#if short(row)}
										{@const have = owned?.[row.card!.oracleId] ?? 0}
										{@const need = needed[row.card!.oracleId]}
										<span
											class="shrink-0 rounded border border-danger/50 px-1 text-xs text-danger tabular-nums"
											title={m.missing_owned({ owned: have, needed: need })}>{have}/{need}</span
										>
									{/if}
									{#if link}
										<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() in href() -->
										<a class="min-w-0 truncate hover:text-accent" href={link}>{row.card?.name}</a>
									{:else}
										<span class="min-w-0 truncate text-text-2"
											>{row.card?.name ?? `${row.cardName} (${m.deck_unknown_card()})`}</span
										>
									{/if}
									<!-- Con i controlli dell'editor, sui telefoni costo e prezzo lasciano spazio al nome. -->
									<span class="ml-auto shrink-0" class:max-sm:hidden={actions}
										><ManaCost cost={row.card?.manaCost} /></span
									>
									<span
										class="w-16 shrink-0 text-right text-xs text-text-2 tabular-nums"
										class:max-sm:hidden={actions}
									>
										{row.card?.priceCm != null ? euro.format(row.card.priceCm) : ''}
									</span>
									<!-- sempre presente, come la colonna del prezzo: le righe restano allineate -->
									<span
										class="w-12 shrink-0 text-xs text-text-2 tabular-nums"
										class:max-sm:hidden={actions}
										>{#if row.card?.priceCm != null}<TrendBadge
												trend={row.card.priceTrend}
											/>{/if}</span
									>
									{@render actions?.(row)}
								</li>
							{/each}
						</ul>
					</div>
				{/each}
			</div>
		{:else}
			<ul class="mt-3 grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3">
				{#each board.groups.flatMap((g) => g.rows) as row (row.board + row.cardName)}
					{@const link = href(row)}
					<li class="relative">
						{#if row.card?.image}
							<!-- eslint-disable svelte/no-navigation-without-resolve -- resolve() in href() -->
							<a href={link}>
								<img
									src={row.card.image}
									alt={row.card.name}
									loading="lazy"
									width="488"
									height="680"
									class="h-auto w-full rounded-[4.5%] bg-surface"
								/>
							</a>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
						{:else}
							<div
								class="flex aspect-[488/680] items-center justify-center rounded-[4.5%] bg-surface p-2 text-center text-sm text-text-2"
							>
								{row.card?.name ?? row.cardName}
							</div>
						{/if}
						<span
							class="absolute top-2 left-2 rounded bg-bg/85 px-1.5 text-sm font-semibold tabular-nums"
							>×{row.quantity}</span
						>
						{#if actions}<div class="mt-1">{@render actions(row)}</div>{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{/each}

<svelte:window onscroll={hidePreview} />
{#if preview}
	<img
		src={preview.src}
		alt=""
		width="146"
		height="204"
		style:top="{preview.top}px"
		style:left="{preview.left}px"
		class="pointer-events-none fixed z-10 w-36 rounded-[4.5%] shadow-lg"
	/>
{/if}
