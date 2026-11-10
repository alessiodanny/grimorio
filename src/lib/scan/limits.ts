/** Limits of the card scan (spec fase 10 parte H §3, §4): the browser and the server share them. */
export const SCAN_LIMITS = {
	/** Photos read per person per UTC day. */
	perUserDay: 300,
	/** Readings in flight at once; the others wait in order. */
	concurrent: 3,
	photoBytes: 2_000_000,
	/** A photo with a shorter side is refused before it costs anything. */
	minSide: 200,
	longSide: 1000,
	jpegQuality: 0.85,
	/** Printings proposed for an uncertain row. */
	candidates: 3,
	confirmRows: 500
} as const;
