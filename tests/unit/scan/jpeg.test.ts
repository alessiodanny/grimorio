import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createFakeReader } from '../../../src/lib/server/scan/fake-reader.ts';
import { jpegSize } from '../../../src/lib/server/scan/jpeg.ts';

const fixture = (name: string) =>
	new Uint8Array(readFileSync(new URL(`../../fixtures/scan/${name}`, import.meta.url)));

describe('jpegSize', () => {
	it('reads the size of a real JPEG', () => {
		expect(jpegSize(fixture('w301.jpg'))).toEqual({ width: 301, height: 420 });
		expect(jpegSize(fixture('w640.jpg'))).toEqual({ width: 640, height: 480 });
	});

	it('refuses a PNG', () => {
		const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
		expect(jpegSize(png)).toBeNull();
	});

	it('refuses random bytes', () => {
		expect(jpegSize(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]))).toBeNull();
	});

	it('refuses a JPEG cut before its frame header', () => {
		const bytes = fixture('w301.jpg');
		let sof = 2;
		while (!(bytes[sof] === 0xff && bytes[sof + 1] === 0xc0)) sof++;
		expect(jpegSize(bytes.slice(0, sof + 4))).toBeNull();
		expect(jpegSize(bytes.slice(0, 3))).toBeNull();
	});
});

describe('createFakeReader', () => {
	it('picks the reading from the width', async () => {
		const reader = createFakeReader();
		expect((await reader.read(fixture('w301.jpg'))).reading).toEqual({
			name: 'Sol Ring',
			set: 'fdc',
			number: '286',
			lang: 'en',
			foil: false
		});
		expect((await reader.read(fixture('w302.jpg'))).reading).toEqual({
			name: 'Lightning Bolt',
			set: null,
			number: null,
			lang: 'en',
			foil: false
		});
		expect((await reader.read(fixture('w303.jpg'))).reading).toMatchObject({
			set: 'trc',
			number: '499',
			foil: true
		});
		const other = await reader.read(fixture('w640.jpg'));
		expect(other.reading).toBeNull();
		expect(other.usage).toEqual({ input_tokens: 0, output_tokens: 0 });
	});
});
