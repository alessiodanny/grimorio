<script lang="ts">
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';

	/**
	 * Scelta della stampa di una riga (fase 4 §6.2): le stampe della carta (`GET /api/cards/<id>`) con set,
	 * numero, lingua e prezzi; "La più economica" toglie la scelta.
	 */
	let {
		oracleId,
		name,
		current,
		onchoose,
		onclose
	}: {
		oracleId: string;
		name: string;
		current: string | null;
		onchoose: (printingId: string | null) => void;
		onclose: () => void;
	} = $props();

	type Printing = {
		id: string;
		set: string;
		cn: string;
		lang: string;
		released: string;
		cm: number | null;
		ct: number | null;
		digital: boolean;
	};

	let dialog: HTMLDialogElement | undefined = $state();
	let printings: Printing[] | null = $state(null);
	const euro = $derived(new Intl.NumberFormat(getLocale(), { style: 'currency', currency: 'EUR' }));
	const price = (value: number | null) => (value === null ? '–' : euro.format(value));

	$effect(() => {
		dialog?.showModal();
		const controller = new AbortController();
		fetch(resolve('/api/cards/[id]', { id: oracleId }), { signal: controller.signal })
			.then((r) => r.json())
			.then((detail: { printings: Printing[] }) => {
				printings = detail.printings.filter((p) => !p.digital);
			})
			.catch(() => {});
		return () => controller.abort();
	});

	function choose(id: string | null) {
		onchoose(id);
		dialog?.close();
	}
</script>

<dialog
	bind:this={dialog}
	{onclose}
	class="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-lg border border-border bg-surface p-0 text-text backdrop:bg-black/60"
	aria-label={m.editor_printing({ name })}
>
	<div class="flex items-center justify-between border-b border-border px-4 py-2">
		<h2 class="font-semibold">{m.editor_printing({ name })}</h2>
		<button type="button" class="text-text-2 hover:text-text" onclick={() => dialog?.close()}
			>{m.editor_close()}</button
		>
	</div>
	<ul class="max-h-[60vh] overflow-y-auto p-2 text-sm">
		<li>
			<button
				type="button"
				class="w-full rounded px-2 py-1.5 text-left hover:bg-bg aria-pressed:text-accent"
				aria-pressed={current === null}
				onclick={() => choose(null)}>{m.editor_printing_cheapest()}</button
			>
		</li>
		{#each printings ?? [] as p (p.id)}
			<li>
				<button
					type="button"
					class="grid w-full grid-cols-[1fr_auto_auto] gap-3 rounded px-2 py-1.5 text-left hover:bg-bg aria-pressed:text-accent"
					aria-pressed={current === p.id}
					onclick={() => choose(p.id)}
				>
					<span
						>{p.set.toUpperCase()} {p.cn} · {p.lang.toUpperCase()} · {p.released.slice(0, 4)}</span
					>
					<span class="text-text-2 tabular-nums">CM {price(p.cm)}</span>
					<span class="text-text-2 tabular-nums">CT {price(p.ct)}</span>
				</button>
			</li>
		{/each}
	</ul>
</dialog>
