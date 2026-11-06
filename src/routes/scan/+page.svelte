<script lang="ts">
	import { onMount } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale, localizeHref } from '#lib/paraglide/runtime.js';
	import { SCAN_LIMITS } from '#lib/scan/limits.ts';
	import { createQueue } from '#lib/scan/queue.ts';
	import {
		addReading,
		applyError,
		applyResult,
		choose,
		removeRow,
		setCondition,
		setFinish,
		setQuantity,
		totals,
		type RowError,
		type ScanRow as Row
	} from '#lib/scan/rows.ts';
	import { loadRows, saveRows } from '#lib/scan/storage.ts';
	import type { Candidate, ScanResult } from '#lib/scan/types.ts';
	import { localized } from '#lib/ui/localized.ts';
	import ScanCamera from '#lib/ui/ScanCamera.svelte';
	import ScanFinish from '#lib/ui/ScanFinish.svelte';
	import ScanRow from '#lib/ui/ScanRow.svelte';
	import type { PageProps } from './$types';

	/**
	 * «Scansiona» (spec fase 10 parte H §3): a burst of photos, each read as soon as it is taken (at
	 * most 3 at once, the others in order), the newest row on top. The rows stay in the browser until
	 * they are added or emptied; the photos stay in memory only, for «Riprova».
	 */
	let { data }: PageProps = $props();

	let rows: Row[] = $state([]);
	let loaded = $state(false);
	let announcement = $state('');
	// reactive, so that «Riprova» shows only while the photo is still here
	const photos = new SvelteMap<string, Blob>();
	let seq = 0;

	const storage = () => {
		try {
			return localStorage;
		} catch {
			return null;
		}
	};
	const userId = $derived(data.signedIn ? data.userId : '');

	onMount(() => {
		if (!data.signedIn) return;
		rows = loadRows(storage(), data.userId);
		seq = rows.reduce((max, r) => Math.max(max, r.seq + 1), 0);
		loaded = true;
	});
	$effect(() => {
		if (loaded && userId) saveRows(storage(), userId, rows);
	});

	const stateWord = (row: Row | undefined) =>
		!row
			? m.scan_state_recognized()
			: row.state === 'recognized'
				? m.scan_state_recognized()
				: row.state === 'uncertain'
					? m.scan_state_uncertain()
					: row.state === 'unrecognized'
						? m.scan_state_unrecognized()
						: m.scan_state_error();
	function announce(id: string, name: string | null) {
		const row = rows.find((r) => r.id === id);
		announcement = m.scan_announce({
			name: row?.candidate?.name ?? name ?? m.scan_reading_name({ n: (row?.seq ?? 0) + 1 }),
			state: stateWord(row)
		});
	}

	const CODES: readonly RowError[] = [
		'budget',
		'limited',
		'disabled',
		'loading',
		'invalid',
		'too-large'
	];

	async function read(id: string) {
		const photo = photos.get(id);
		if (!photo) return;
		try {
			const form = new FormData();
			form.set('photo', photo, 'photo.jpg');
			const res = await fetch(resolve('/api/me/scan'), { method: 'POST', body: form });
			const body = await res.json().catch(() => null);
			if (res.ok && body?.status) {
				const result = body as ScanResult;
				rows = applyResult(rows, id, result);
				photos.delete(id);
				announce(id, result.status === 'recognized' ? result.candidate.name : null);
				return;
			}
			const code = body?.error?.code as RowError;
			rows = applyError(rows, id, CODES.includes(code) ? code : 'error');
			if (code === 'invalid' || code === 'too-large') photos.delete(id);
		} catch {
			rows = applyError(rows, id, 'error');
		}
		announce(id, null);
	}

	const queue = createQueue<string>(SCAN_LIMITS.concurrent, read);

	function add(photo: Blob) {
		const id = `${Date.now().toString(36)}-${seq}`;
		photos.set(id, photo);
		rows = addReading(rows, id, seq++);
		queue.push(id);
	}

	function retry(id: string) {
		rows = rows.map((r) => (r.id === id ? { ...r, state: 'reading', error: null } : r));
		queue.push(id);
	}

	function result(id: string, outcome: ScanResult) {
		rows = applyResult(rows, id, outcome);
		announce(id, outcome.status === 'recognized' ? outcome.candidate.name : null);
	}

	// «Altra stampa»: every printing of the card, in a dialog
	let dialog: HTMLDialogElement | undefined = $state();
	let picking: { id: string; name: string; candidates: Candidate[] | null } | null = $state(null);
	async function openPrintings(row: Row) {
		const oracleId = row.candidate?.oracleId ?? row.candidates[0]?.oracleId;
		if (!oracleId) return;
		picking = { id: row.id, name: row.candidate?.name ?? row.candidates[0].name, candidates: null };
		dialog?.showModal();
		const res = await fetch(
			`${resolve('/api/me/scan/printings')}?oracleId=${encodeURIComponent(oracleId)}&lang=${encodeURIComponent(row.lang)}`
		).catch(() => null);
		const candidates = res?.ok ? ((await res.json()).candidates as Candidate[]) : [];
		if (picking?.id === row.id) picking = { ...picking, candidates };
	}

	const sum = $derived(totals(rows));
	const money = $derived(
		new Intl.NumberFormat(getLocale(), { style: 'currency', currency: 'EUR' })
	);
	const loginHref = $derived(
		`${resolve(localized('/login'))}?next=${encodeURIComponent(localizeHref(page.url.pathname))}`
	);
	const button =
		'rounded border border-accent bg-surface px-4 py-2 font-medium text-accent hover:bg-bg';
</script>

<svelte:head>
	<title>{m.scan_title()} · {m.app_name()}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<article class="mx-auto max-w-3xl">
	<h1 class="text-2xl font-semibold">{m.scan_title()}</h1>

	{#if !data.signedIn}
		<p class="mt-3">{m.scan_login()}</p>
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() in loginHref, più la query -->
		<a class="mt-4 inline-block {button}" href={loginHref}>{m.scan_login_link()}</a>
	{:else if !data.enabled}
		<p class="mt-3">{m.scan_disabled()}</p>
	{:else}
		<p class="mt-2 text-sm text-text-2">{m.scan_intro()}</p>

		<div class="mt-4">
			<ScanCamera onphoto={add} />
		</div>
		<p class="mt-3 text-xs text-text-2">{m.scan_old_cards()}</p>

		<div class="mt-6 flex flex-wrap items-baseline gap-x-4 gap-y-1" data-testid="scan-total">
			<p class="text-lg font-semibold tabular-nums">
				{sum.cards === 1
					? m.scan_total_one({ value: money.format(sum.value) })
					: m.scan_total({ count: sum.cards, value: money.format(sum.value) })}
			</p>
			{#if sum.unresolved > 0}
				<p class="text-sm text-text-2">
					{sum.unresolved === 1
						? m.scan_unresolved_one()
						: m.scan_unresolved({ count: sum.unresolved })}
				</p>
			{/if}
			{#if sum.unpriced > 0}
				<p class="text-sm text-text-2">
					{sum.unpriced === 1 ? m.scan_unpriced_one() : m.scan_unpriced({ count: sum.unpriced })}
				</p>
			{/if}
		</div>

		<ScanFinish
			{rows}
			decks={data.decks}
			ondone={() => {
				rows = rows.filter((r) => r.state !== 'recognized');
			}}
			onclear={() => {
				rows = [];
				photos.clear();
			}}
		/>

		<p class="sr-only" aria-live="polite" data-testid="scan-announce">{announcement}</p>

		{#if rows.length === 0}
			<p class="mt-6 text-text-2">{m.scan_empty()}</p>
		{:else}
			<ul class="mt-4 divide-y divide-border border-y border-border">
				{#each rows as row (row.id)}
					<ScanRow
						{row}
						number={row.seq + 1}
						canRetry={photos.has(row.id)}
						onchoose={(c) => {
							rows = choose(rows, row.id, c);
							announce(row.id, c.name);
						}}
						onresult={(r) => result(row.id, r)}
						onfinish={(f) => (rows = setFinish(rows, row.id, f))}
						onquantity={(q) => (rows = setQuantity(rows, row.id, q))}
						oncondition={(c) => (rows = setCondition(rows, row.id, c))}
						onretry={() => retry(row.id)}
						onremove={() => {
							photos.delete(row.id);
							rows = removeRow(rows, row.id);
						}}
						onprintings={() => openPrintings(row)}
					/>
				{/each}
			</ul>
		{/if}
	{/if}
</article>

<dialog
	bind:this={dialog}
	class="m-auto max-h-[80vh] w-[min(36rem,92vw)] rounded border border-border bg-bg p-4 text-text backdrop:bg-black/50"
	onclose={() => (picking = null)}
>
	{#if picking}
		<h2 class="font-semibold">{m.scan_printings_title({ name: picking.name })}</h2>
		{#if picking.candidates === null}
			<p class="mt-2 text-sm text-text-2">{m.scan_printings_loading()}</p>
		{:else}
			<ul class="mt-3 grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2">
				{#each picking.candidates as candidate (candidate.printingId)}
					<li>
						<button
							type="button"
							class="w-full rounded border border-border p-1 text-left text-xs hover:border-accent"
							onclick={() => {
								if (picking) rows = choose(rows, picking.id, candidate);
								dialog?.close();
							}}
						>
							{#if candidate.image}
								<img
									src={candidate.image}
									alt=""
									width="146"
									height="204"
									loading="lazy"
									class="w-full rounded-[4.5%]"
								/>
							{/if}
							<span class="mt-1 block tabular-nums"
								>{candidate.set.toUpperCase()} {candidate.cn} · {candidate.lang.toUpperCase()}</span
							>
						</button>
					</li>
				{/each}
			</ul>
		{/if}
		<button
			type="button"
			class="mt-3 rounded border border-border px-3 py-1.5 text-sm hover:border-accent"
			onclick={() => dialog?.close()}>{m.scan_close()}</button
		>
	{/if}
</dialog>
