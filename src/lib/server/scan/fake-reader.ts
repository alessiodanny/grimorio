/**
 * A reader without network for the e2e tests (`TAPPED_FAKE_TRANSLATOR=1`): the reading depends on the
 * photo's width, so each fixture in tests/fixtures/scan gives a known answer.
 */
import type { Reading } from '#lib/scan/types.ts';
import { jpegSize } from './jpeg.ts';
import type { ScanReader } from './reader.ts';

const SOL_RING: Reading = { name: 'Sol Ring', set: 'fdc', number: '286', lang: 'en', foil: false };
const BY_WIDTH: Record<number, Reading> = {
	301: SOL_RING,
	302: { name: 'Lightning Bolt', set: null, number: null, lang: 'en', foil: false },
	// a foil Sol Ring of another printing: the fdc one has no foil finish
	303: { ...SOL_RING, set: 'trc', number: '499', foil: true }
};

export function createFakeReader(): ScanReader {
	return {
		async read(photo) {
			await new Promise((done) => setTimeout(done, 50));
			const width = jpegSize(photo)?.width ?? 0;
			return {
				reading: BY_WIDTH[width] ?? null,
				usage: { input_tokens: 0, output_tokens: 0 },
				model: 'claude-haiku-5-5',
				latencyMs: 50
			};
		}
	};
}
