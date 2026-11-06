/**
 * Width and height of a JPEG from its frame header (SOF), without decoding it: the scan refuses what
 * is not a JPEG before it costs anything. Anything broken gives null.
 */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
	if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
	let at = 2;
	while (at + 4 <= bytes.length) {
		if (bytes[at] !== 0xff) return null;
		const marker = bytes[at + 1];
		if (marker === 0xff) {
			at++; // fill byte
			continue;
		}
		const length = (bytes[at + 2] << 8) | bytes[at + 3];
		if (length < 2) return null;
		const isSof = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
		if (isSof) {
			if (at + 9 > bytes.length) return null;
			const height = (bytes[at + 5] << 8) | bytes[at + 6];
			const width = (bytes[at + 7] << 8) | bytes[at + 8];
			return width > 0 && height > 0 ? { width, height } : null;
		}
		if (marker === 0xd9 || marker === 0xda) return null; // end, or scan data before any frame
		at += 2 + length;
	}
	return null;
}
