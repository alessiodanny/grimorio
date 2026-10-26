import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import type { BulkMeta, ScryfallSource } from '../../src/lib/server/scryfall/client.ts';

const MINI = new URL('./mini/', import.meta.url);

export interface FakeSourceOptions {
	/** Overrides `updated_at` of every bulk file (default: the one in bulk-data.json). */
	updatedAt?: string;
	/** Replaces the content of a bulk file, keyed by its `download_uri` (e.g. `oracle_cards.json`). */
	overrides?: Record<string, unknown[]>;
}

const readMini = <T>(file: string): T[] => JSON.parse(readFileSync(new URL(file, MINI), 'utf8'));

/** A ScryfallSource serving `tests/fixtures/mini` from disk, with no network. */
export function createFakeSource(opts: FakeSourceOptions = {}): ScryfallSource {
	return {
		async getBulkMeta() {
			return readMini<BulkMeta>('bulk-data.json').map((m) => ({
				...m,
				updated_at: opts.updatedAt ?? m.updated_at
			}));
		},
		async download(uri, destPath) {
			const override = opts.overrides?.[uri];
			if (override) writeFileSync(destPath, JSON.stringify(override));
			else copyFileSync(new URL(uri, MINI), destPath);
		},
		async getSets() {
			return readMini('sets.json');
		}
	};
}
