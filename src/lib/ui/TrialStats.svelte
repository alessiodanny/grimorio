<script lang="ts">
	import { oddsOf, percentLabel } from '#lib/deck/trial/odds.ts';
	import type { SideStats, TrialStats } from '#lib/deck/trial/simulate.ts';
	import * as m from '#lib/paraglide/messages.js';

	/**
	 * The statistics of the trial page (spec fase 10 §6.3): every probability in number and in words,
	 * «75% (3 mani su 4)»; two columns, on the play and on the draw.
	 */
	let { stats, locale }: { stats: TrialStats; locale: string } = $props();

	const one = $derived(new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }));
	const games = $derived(new Intl.NumberFormat(locale).format(stats.games));

	const WORDS = {
		never: m.trial_odds_never,
		always: m.trial_odds_always,
		rare: m.trial_odds_rare,
		almost: m.trial_odds_almost
	};

	function words(p: number, unit: 'hands' | 'games') {
		const odds = oddsOf(p);
		if (odds.kind !== 'fraction') return WORDS[odds.kind]();
		return unit === 'hands' ? m.trial_odds_hands(odds) : m.trial_odds_games(odds);
	}
	const odds = (p: number, unit: 'hands' | 'games' = 'games') =>
		m.trial_odds({ percent: percentLabel(p), words: words(p, unit) });

	type Row = { label: string; value: (side: SideStats) => string };
	const TURNS = [1, 2, 3, 4];
	const lands = $derived<Row[]>([
		...TURNS.map((turn) => ({
			label: m.trial_row_land_every({ turn }),
			value: (s: SideStats) => odds(s.landEveryTurn[turn - 1])
		})),
		...TURNS.map((t) => ({
			label: m.trial_row_lands_seen({ turn: t + 1 }),
			value: (s: SideStats) => one.format(s.landsSeen[t - 1])
		})),
		{ label: m.trial_row_screw(), value: (s: SideStats) => odds(s.screw) },
		{ label: m.trial_row_flood(), value: (s: SideStats) => odds(s.flood) }
	]);
	const curve = $derived<Row[]>(
		TURNS.flatMap((turn) => [
			{
				label: m.trial_row_any_spell({ turn }),
				value: (s: SideStats) => odds(s.anySpell[turn - 1])
			},
			{
				label: m.trial_row_on_curve({ turn }),
				value: (s: SideStats) => odds(s.onCurve[turn - 1])
			}
		])
	);
	const keyRows = (k: number): Row[] => [
		{
			label: m.trial_key_mean_row(),
			value: (s) => {
				const mean = s.keys[k].meanTurn;
				return mean === null ? m.trial_key_never() : m.trial_key_mean({ turn: one.format(mean) });
			}
		},
		...[4, 5, 6].map((turn, b) => ({
			label: m.trial_key_by_row({ turn }),
			value: (s: SideStats) => odds(s.keys[k].by[b])
		}))
	];
	const th = 'px-2 py-1.5 text-left font-medium';
	const td = 'px-2 py-1.5 tabular-nums';
</script>

{#snippet table(caption: string, rows: Row[])}
	<div class="mt-4 overflow-x-auto">
		<table class="w-full text-sm">
			<caption class="text-left font-semibold">{caption}</caption>
			<thead class="text-text-2">
				<tr class="border-b border-border">
					<th scope="col" class={th}>{m.trial_col_what()}</th>
					<th scope="col" class={th}>{m.trial_on_play()}</th>
					<th scope="col" class={th}>{m.trial_on_draw()}</th>
				</tr>
			</thead>
			<tbody>
				{#each rows as row (row.label)}
					<tr class="border-b border-border/60">
						<th scope="row" class="{th} font-normal">{row.label}</th>
						<td class={td}>{row.value(stats.play)}</td>
						<td class={td}>{row.value(stats.draw)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/snippet}

<p class="mt-1 text-sm text-text-2">{m.trial_stats_note({ games })}</p>

<div class="mt-4 overflow-x-auto">
	<table class="w-full text-sm">
		<caption class="text-left font-semibold">{m.trial_opening_heading()}</caption>
		<thead class="text-text-2">
			<tr class="border-b border-border">
				<th scope="col" class={th}>{m.trial_col_what()}</th>
				<th scope="col" class={th}>{m.trial_col_odds()}</th>
			</tr>
		</thead>
		<tbody>
			{#each [[m.trial_row_opening_low(), stats.opening.low], [m.trial_row_opening_mid(), stats.opening.mid], [m.trial_row_opening_high(), stats.opening.high]] as [label, p] (label)}
				<tr class="border-b border-border/60">
					<th scope="row" class="{th} font-normal">{label}</th>
					<td class={td}>{odds(p as number, 'hands')}</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

{@render table(m.trial_lands_heading(), lands)}
{@render table(m.trial_curve_heading(), curve)}

{#if stats.play.keys.length > 0}
	<div data-testid="trial-keys">
		{#each stats.play.keys as key, k (key.oracleId)}
			{@render table(`${m.trial_keys_heading()}: ${key.name}`, keyRows(k))}
		{/each}
		<p class="mt-2 text-xs text-text-2">{m.trial_key_mean_note()}</p>
	</div>
{/if}
