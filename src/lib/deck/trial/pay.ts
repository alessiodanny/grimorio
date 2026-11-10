/**
 * Mana costs and paying them in the simulation (spec fase 10 §6.4): only sources of the right
 * colours pay a coloured symbol; hybrid takes either colour, Phyrexian any mana, `{C}` only a
 * colourless source; X is 0.
 */
import { MANA_COLORS, type ManaColor } from '../types.ts';
import type { Cost, ManaUnit } from './types.ts';

const COLOURS = MANA_COLORS.filter((c) => c !== 'C');
const isColour = (part: string): part is ManaColor => (COLOURS as readonly string[]).includes(part);

/** From the symbols of the index (`{R: 2, '1': 1, 'G/U': 1}`) to the cost the simulation pays. */
export function costOf(manaSymbols: Record<string, number>): Cost {
	const cost: Cost = { generic: 0, pips: [] };
	for (const [symbol, count] of Object.entries(manaSymbols)) {
		const parts = symbol.split('/');
		let pip: ManaColor[] | null = null;
		let generic = 0;
		if (/^\d+$/.test(symbol)) generic = Number(symbol);
		else if (symbol === 'X' || symbol === 'Y' || symbol === 'Z') generic = 0;
		else if (symbol === 'C') pip = ['C'];
		else if (parts.includes('P'))
			generic = 1; // Phyrexian: payable with any mana
		else if (parts.every(isColour))
			pip = parts as ManaColor[]; // a colour, or hybrid
		else if (parts.length === 2 && /^\d+$/.test(parts[0]) && isColour(parts[1]))
			pip = [parts[1]]; // {2/W}: the colour is the cheaper half
		else generic = 1; // snow and anything else: one mana of any kind
		for (let i = 0; i < count; i++) {
			if (pip) cost.pips.push([...pip]);
			else cost.generic += generic;
		}
	}
	return cost;
}

/**
 * Pays `cost` with the mana not `used` yet; if it can, marks the mana spent and returns true,
 * otherwise leaves `used` as it was. The coloured symbols go first, fewer colours first, each to
 * the unspent mana of fewer colours that pays it; when that greedy choice blocks a later symbol
 * (`{W}{U}` with W/U and W/B lands) a small search tries the other choices. The generic part then
 * takes the unspent mana with fewer colours.
 */
export function payWith(cost: Cost, units: ManaUnit[], used: boolean[]): boolean {
	let free = 0;
	for (let i = 0; i < units.length; i++) if (!used[i]) free++;
	if (free < cost.pips.length + cost.generic) return false;
	const pips =
		cost.pips.length > 1 ? [...cost.pips].sort((a, b) => a.length - b.length) : cost.pips;
	const taken: number[] = [];
	const fits = (i: number, pip: readonly ManaColor[]) =>
		!used[i] && !taken.includes(i) && units[i].some((c) => pip.includes(c));
	// pays symbol `p` and the ones after it; `tried` holds the choices for `p` that led nowhere
	const match = (p: number): boolean => {
		if (p === pips.length) return true;
		const tried: number[] = [];
		for (;;) {
			let best = -1;
			for (let i = 0; i < units.length; i++) {
				if (
					fits(i, pips[p]) &&
					!tried.includes(i) &&
					(best < 0 || units[i].length < units[best].length)
				)
					best = i;
			}
			if (best < 0) return false;
			taken.push(best);
			if (match(p + 1)) return true;
			taken.pop();
			tried.push(best);
		}
	};
	if (!match(0)) return false;
	const generic: number[] = [];
	for (let n = 0; n < cost.generic; n++) {
		let best = -1;
		for (let i = 0; i < units.length; i++) {
			if (
				!used[i] &&
				!taken.includes(i) &&
				!generic.includes(i) &&
				(best < 0 || units[i].length < units[best].length)
			)
				best = i;
		}
		if (best < 0) return false;
		generic.push(best);
	}
	for (const i of taken) used[i] = true;
	for (const i of generic) used[i] = true;
	return true;
}
