/**
 * Which reader the app uses: Claude, or the fake one when `TAPPED_FAKE_TRANSLATOR=1` (e2e tests only,
 * the same variable as the natural-language search; deploy/ never sets it).
 */
import type { ScanConfig } from './config.ts';
import { createFakeReader } from './fake-reader.ts';
import { createClaudeReader, type ScanReader } from './reader.ts';

export function chooseReader(config: ScanConfig, fakeFlag: string | undefined): ScanReader {
	return fakeFlag === '1' ? createFakeReader() : createClaudeReader(config);
}
