import { describe, expect, it } from 'vitest';
import { coverCrop, targetSize } from '../../../src/lib/scan/image.ts';

describe('targetSize', () => {
	it('shrinks the long side to 1,000 px and never enlarges', () => {
		expect(targetSize(4000, 3000)).toEqual({ width: 1000, height: 750 });
		expect(targetSize(3000, 4000)).toEqual({ width: 750, height: 1000 });
		expect(targetSize(800, 600)).toEqual({ width: 800, height: 600 });
	});
});

describe('coverCrop', () => {
	it('maps the guide of a cover video into the frame, with its margin', () => {
		// a 1920×1080 video in a 400×800 view: scaled by 800/1080, 1422 px wide, centred
		const guide = { x: 60, y: 120, w: 280, h: 391 };
		const crop = coverCrop({ w: 1920, h: 1080 }, { w: 400, h: 800 }, guide);
		expect(crop.sx).toBeGreaterThanOrEqual(0);
		expect(crop.sy).toBeGreaterThanOrEqual(0);
		expect(crop.sx + crop.sw).toBeLessThanOrEqual(1920);
		expect(crop.sy + crop.sh).toBeLessThanOrEqual(1080);
		expect(crop.sw / crop.sh).toBeCloseTo(280 / 391, 1);
		// the centre of the guide is the centre of the frame
		expect(crop.sx + crop.sw / 2).toBeCloseTo(960, 0);
	});

	it('stays inside the frame when the margin would leave it', () => {
		const crop = coverCrop({ w: 640, h: 480 }, { w: 640, h: 480 }, { x: 0, y: 0, w: 640, h: 480 });
		expect(crop).toEqual({ sx: 0, sy: 0, sw: 640, sh: 480 });
	});
});
