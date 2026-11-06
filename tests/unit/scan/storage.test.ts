import { describe, expect, it } from 'vitest';
import { addReading, applyResult } from '../../../src/lib/scan/rows.ts';
import { loadRows, saveRows, storageKey } from '../../../src/lib/scan/storage.ts';

function memory(): Storage {
	const data = new Map<string, string>();
	return {
		get length() {
			return data.size;
		},
		clear: () => data.clear(),
		getItem: (k) => data.get(k) ?? null,
		key: (i) => [...data.keys()][i] ?? null,
		removeItem: (k) => void data.delete(k),
		setItem: (k, v) => void data.set(k, v)
	};
}
const throwing = {
	getItem() {
		throw new Error('blocked');
	},
	setItem() {
		throw new Error('blocked');
	},
	removeItem() {
		throw new Error('blocked');
	}
} as unknown as Storage;

const rows = applyResult(addReading([], 'a', 0), 'a', { status: 'unrecognized', name: 'X' });

describe('storage of the burst', () => {
	it('saves and finds the rows of the same person only', () => {
		const storage = memory();
		saveRows(storage, 'u1', rows);
		expect(loadRows(storage, 'u1')).toEqual(rows);
		expect(loadRows(storage, 'u2')).toEqual([]);
		expect(storage.getItem(storageKey('u1'))).not.toBeNull();
	});

	it('removes the key for an empty list', () => {
		const storage = memory();
		saveRows(storage, 'u1', rows);
		saveRows(storage, 'u1', []);
		expect(storage.getItem(storageKey('u1'))).toBeNull();
	});

	it('survives broken data, another version and a blocked storage', () => {
		const storage = memory();
		storage.setItem(storageKey('u1'), '{');
		expect(loadRows(storage, 'u1')).toEqual([]);
		storage.setItem(storageKey('u1'), JSON.stringify({ version: 99, rows }));
		expect(loadRows(storage, 'u1')).toEqual([]);
		expect(loadRows(throwing, 'u1')).toEqual([]);
		expect(() => saveRows(throwing, 'u1', rows)).not.toThrow();
		expect(loadRows(null, 'u1')).toEqual([]);
	});

	it('brings a reading back as lost', () => {
		const storage = memory();
		saveRows(storage, 'u1', addReading([], 'p', 0));
		expect(loadRows(storage, 'u1')[0].state).toBe('lost');
	});
});
