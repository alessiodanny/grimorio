/**
 * The fixed instruction of the card scan (spec fase 10 parte H §2): the model only reads, our index
 * decides. Its version (hash) goes in the request log.
 */
import { createHash } from 'node:crypto';

const TEXT = `You read photos of Magic: The Gathering cards for a collection app. Each photo shows one card.

Read, exactly as printed:
- name: the card name in the title bar, in the language it is printed in (do not translate it). For a double-faced card, the name of the face you see.
- set: the set code in the bottom-left info line (usually three or four letters, for example "FDN").
- number: the collector number in the same line, only the part before the slash (for "0163/280" answer "0163"), without the set total.
- lang: the language of the printed text, as a Scryfall code: en, it, de, fr, es, pt, ja, ko, ru, zhs, zht.
- foil: true if the card surface shows rainbow, iridescent foil reflections; false otherwise.

Leave a field empty ("") when you cannot read it with confidence: do not guess, do not fill in a value from memory. Older cards have no set code or number at the bottom: leave them empty.
Answer readable: false when there is no Magic card, or the card cannot be read at all.`;

let cached: { text: string; version: string } | undefined;

export function buildScanPrompt(): { text: string; version: string } {
	if (cached) return cached;
	cached = { text: TEXT, version: createHash('sha256').update(TEXT).digest('hex').slice(0, 12) };
	return cached;
}
