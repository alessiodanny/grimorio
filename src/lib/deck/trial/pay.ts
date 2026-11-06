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
 * otherwise leaves `used` as it was. Greedy: the symbols with fewer colours first, each with the
 * unspent mana of fewer colours that pays it, then the generic part with the mana of fewer colours.
 */
export function payWith(cost: Cost, units: ManaUnit[], used: boolean[]): boolean {
	const taken: number[] = [];
	const free = (i: number) => !used[i] && !taken.includes(i);
	const pick = (fits: (unit: ManaUnit) => boolean) => {
		let best = -1;
		for (let i = 0; i < units.length; i++) {
			if (free(i) && fits(units[i]) && (best < 0 || units[i].length < units[best].length)) best = i;
		}
		return best;
	};
	const pips = [...cost.pips].sort((a, b) => a.length - b.length);
	for (const pip of pips) {
		const i = pick((unit) => unit.some((c) => pip.includes(c)));
		if (i < 0) return false;
		taken.push(i);
	}
	for (let n = 0; n < cost.generic; n++) {
		const i = pick(() => true);
		if (i < 0) return false;
		taken.push(i);
	}
	for (const i of taken) used[i] = true;
	return true;
}
