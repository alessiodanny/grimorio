<script lang="ts">
	import type { Role } from '#lib/budget/roles.ts';
	import type { Reason } from '#lib/budget/similar.ts';
	import * as m from '#lib/paraglide/messages.js';
	import type { BudgetRowView } from '#lib/server/budget/run.ts';
	import { smallImage } from './results.ts';

	/**
	 * One card of the budget version (spec fase 6 §7): the card, its alternatives with price and
	 * reasons, and the choice between keeping it and one of them (a radio group of the save form).
	 */
	let {
		row,
		choice,
		onchoose,
		euro
	}: {
		row: BudgetRowView;
		/** `keep`, or the oracle id of the chosen alternative. */
		choice: string;
		onchoose: (value: string) => void;
		euro: (cents: number) => string;
	} = $props();

	const ROLE_NAMES: Record<Role, () => string> = {
		removal: m.budget_role_removal,
		counter: m.budget_role_counter,
		draw: m.budget_role_draw,
		tutor: m.budget_role_tutor,
		ramp: m.budget_role_ramp,
		mana: m.budget_role_mana,
		wipe: m.budget_role_wipe,
		'artifact-removal': m.budget_role_artifact_removal,
		bounce: m.budget_role_bounce,
		discard: m.budget_role_discard,
		tokens: m.budget_role_tokens,
		lifegain: m.budget_role_lifegain,
		recursion: m.budget_role_recursion,
		protection: m.budget_role_protection,
		pump: m.budget_role_pump,
		counters: m.budget_role_counters,
		sacrifice: m.budget_role_sacrifice,
		mill: m.budget_role_mill,
		'graveyard-hate': m.budget_role_graveyard_hate
	};

	function reasonText(r: Reason): string {
		switch (r.code) {
			case 'same-effect':
				return m.budget_reason_same_effect();
			case 'same-role':
				return m.budget_reason_role({
					roles: r.roles.map((role) => ROLE_NAMES[role]()).join(', ')
				});
			case 'cmc':
				return r.delta === 0
					? m.budget_reason_cmc_same()
					: m.budget_reason_cmc({ delta: r.delta > 0 ? `+${r.delta}` : `−${-r.delta}` });
			case 'speed':
				return r.to === 'instant' ? m.budget_reason_instant() : m.budget_reason_sorcery();
			case 'body':
				return m.budget_reason_body({ from: r.from, to: r.to });
			case 'enters-tapped':
				return m.budget_reason_tapped();
			case 'same-colors':
				return m.budget_reason_colors();
		}
	}

	const name = $derived(`swap:${row.oracleId}`);
	const option =
		'flex cursor-pointer items-center gap-3 px-3 py-2 has-checked:bg-surface hover:bg-surface';
</script>

<fieldset class="rounded-lg border border-border" data-testid="budget-row">
	<legend class="sr-only">{row.facts.name}</legend>
	<label class="{option} rounded-t-lg">
		<input
			type="radio"
			{name}
			value="keep"
			checked={choice === 'keep'}
			onchange={() => onchoose('keep')}
		/>
		{#if row.facts.image}
			<img
				src={smallImage(row.facts.image)}
				alt=""
				width="146"
				height="204"
				loading="lazy"
				class="w-12 shrink-0 rounded-[4.5%]"
			/>
		{/if}
		<span class="min-w-0 flex-1">
			<span class="block font-medium">{row.facts.name}</span>
			<span class="block text-xs text-text-2">
				{m.budget_keep()} · {m.budget_to_buy({ count: row.toBuy })}{row.owned
					? ` · ${m.budget_owned({ count: row.owned })}`
					: ''}
			</span>
		</span>
		<span class="shrink-0 text-right text-sm tabular-nums">
			{euro(row.price * row.toBuy)}
			{#if row.toBuy > 1}
				<span class="block text-xs text-text-2">{m.buy_each({ price: euro(row.price) })}</span>
			{/if}
		</span>
	</label>
	<ul class="divide-y divide-border border-t border-border">
		{#each row.alternatives as alt (alt.oracleId)}
			<li>
				<label class={option}>
					<input
						type="radio"
						{name}
						value={alt.oracleId}
						checked={choice === alt.oracleId}
						onchange={() => onchoose(alt.oracleId)}
					/>
					{#if alt.facts.image}
						<img
							src={smallImage(alt.facts.image)}
							alt=""
							width="146"
							height="204"
							loading="lazy"
							class="w-12 shrink-0 rounded-[4.5%]"
						/>
					{/if}
					<span class="min-w-0 flex-1">
						<span class="block font-medium">{alt.facts.name}</span>
						<span class="block text-xs text-text-2">
							{alt.reasons.map(reasonText).join(' · ')}
						</span>
					</span>
					<span class="shrink-0 text-right text-sm tabular-nums">
						{euro(alt.price * row.toBuy)}
						{#if row.toBuy > 1}
							<span class="block text-xs text-text-2">{m.buy_each({ price: euro(alt.price) })}</span
							>
						{/if}
					</span>
				</label>
			</li>
		{/each}
	</ul>
</fieldset>
