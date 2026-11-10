/**
 * The photo of the scan in the browser (spec fase 10 parte H §2): long side 1,000 px at most, JPEG,
 * drawn again on a canvas so that no EXIF or position survives.
 */
import { SCAN_LIMITS } from './limits.ts';

export function targetSize(
	width: number,
	height: number,
	longSide: number = SCAN_LIMITS.longSide
): { width: number; height: number } {
	const scale = Math.min(1, longSide / Math.max(width, height));
	return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

type Rect = { x: number; y: number; w: number; h: number };

/**
 * The guide drawn over a video shown with `object-fit: cover`, in the video's own pixels, a margin
 * wider on each side and kept inside the frame.
 */
export function coverCrop(
	video: { w: number; h: number },
	view: { w: number; h: number },
	guide: Rect,
	margin = 0.08
): { sx: number; sy: number; sw: number; sh: number } {
	const scale = Math.max(view.w / video.w, view.h / video.h);
	const offsetX = (view.w - video.w * scale) / 2;
	const offsetY = (view.h - video.h * scale) / 2;
	const w = (guide.w / scale) * (1 + 2 * margin);
	const h = (guide.h / scale) * (1 + 2 * margin);
	const cx = (guide.x + guide.w / 2 - offsetX) / scale;
	const cy = (guide.y + guide.h / 2 - offsetY) / scale;
	const sx = Math.max(0, Math.round(cx - w / 2));
	const sy = Math.max(0, Math.round(cy - h / 2));
	return {
		sx,
		sy,
		sw: Math.min(video.w, Math.round(cx + w / 2)) - sx,
		sh: Math.min(video.h, Math.round(cy + h / 2)) - sy
	};
}

function toJpeg(
	source: CanvasImageSource,
	crop: { sx: number; sy: number; sw: number; sh: number }
): Promise<Blob> {
	const size = targetSize(crop.sw, crop.sh);
	const canvas = document.createElement('canvas');
	canvas.width = size.width;
	canvas.height = size.height;
	canvas
		.getContext('2d')!
		.drawImage(source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, size.width, size.height);
	return new Promise((resolve, reject) =>
		canvas.toBlob(
			(blob) => (blob ? resolve(blob) : reject(new Error('JPEG encoding failed'))),
			'image/jpeg',
			SCAN_LIMITS.jpegQuality
		)
	);
}

/** One frame of the camera, cut to the guide. */
export const photoFromVideo = (
	video: HTMLVideoElement,
	crop: { sx: number; sy: number; sw: number; sh: number }
) => toJpeg(video, crop);

/** A photo from the device, turned upright by its EXIF orientation and drawn again without it. */
export async function photoFromFile(file: File): Promise<Blob> {
	const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
	try {
		return await toJpeg(bitmap, { sx: 0, sy: 0, sw: bitmap.width, sh: bitmap.height });
	} finally {
		bitmap.close();
	}
}
