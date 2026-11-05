import { describe, expect, it } from 'vitest';
import { PREVIEW, previewTop } from '#lib/ui/hover-preview.ts';

describe('previewTop', () => {
	it('opens downwards from the top of the row when the preview fits below', () => {
		expect(previewTop({ top: 100, bottom: 130 }, 800)).toBe(100);
	});

	it('opens upwards, aligned to the bottom of the row, near the bottom of the screen', () => {
		expect(previewTop({ top: 700, bottom: 730 }, 800)).toBe(730 - PREVIEW.height);
	});

	it('still opens downwards when it fits exactly, margin included', () => {
		expect(previewTop({ top: 591, bottom: 621 }, 800)).toBe(591);
	});

	it('never goes above the margin on a screen shorter than the preview', () => {
		expect(previewTop({ top: 20, bottom: 60 }, 150)).toBe(PREVIEW.margin);
	});
});
