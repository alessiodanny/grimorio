/**
 * The 10,000 games of the trial page (spec fase 10 §6.3), off the main thread: it gets a deck and a
 * seed, and answers with the statistics.
 */
import { simulateTrial, type TrialStats } from './simulate.ts';
import type { TrialDeck } from './types.ts';

export interface TrialRequest {
	deck: TrialDeck;
	seed: number;
}

const scope = self as unknown as {
	onmessage: ((event: MessageEvent<TrialRequest>) => void) | null;
	postMessage: (message: TrialStats) => void;
};

scope.onmessage = (event) => {
	scope.postMessage(simulateTrial(event.data.deck, { seed: event.data.seed }));
};
