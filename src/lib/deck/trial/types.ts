/**
 * Types of the trial hand and of its simulation (spec fase 10 §6). Pure TypeScript: the server builds
 * a `TrialDeck`, the browser plays it by hand and simulates it in a Web Worker.
 */
import type { ManaColor } from '../types.ts';

/** A mana cost: generic mana, and for each coloured symbol the colours that pay it. */
export interface Cost {
	generic: number;
	pips: ManaColor[][];
}

/** What a card does for the mana of the simulation (§6.4). */
export type ManaRole =
	| { kind: 'none' }
	/** A land; a fetch land counts as a land of every colour of the deck. */
	| { kind: 'land'; colors: ManaColor[]; tapped: boolean; fetch: boolean }
	/** A non-creature permanent that makes mana: from the turn it enters. */
	| { kind: 'rock'; colors: ManaColor[]; amount: number }
	/** A creature that makes mana: from the turn after. */
	| { kind: 'dork'; colors: ManaColor[]; amount: number }
	/** A spell that puts lands onto the battlefield: they count from the turn after. */
	| { kind: 'ramp'; lands: number };

export interface TrialCard {
	oracleId: string;
	name: string;
	/** `small` image of the printing of the deck, or null. */
	image: string | null;
	quantity: number;
	cmc: number;
	cost: Cost;
	mana: ManaRole;
	/** Key card, starred by the owner (§6.3). Commanders count by themselves. */
	key: boolean;
}

export interface TrialDeck {
	/** The main deck. */
	cards: TrialCard[];
	/** Always aside and available (§6.2). */
	commanders: TrialCard[];
	/** Colours of the deck, for fetch lands and the lands of ramp spells. */
	colors: ManaColor[];
}

/** One mana: the colours it can be. */
export type ManaUnit = readonly ManaColor[];

/** Random numbers in [0, 1). */
export type Rng = () => number;
