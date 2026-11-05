/** The euro axis of `DailyChart` (spec fase 7 §5): about three steps of 1, 2, 2.5 or 5 × 10ⁿ cents. */
export function euroScale(known: number[]): { min: number; max: number; ticks: number[] } {
	if (!known.length) return { min: 0, max: 100, ticks: [0, 50, 100] };
	let lo = Math.min(...known);
	let hi = Math.max(...known);
	if (lo === hi) {
		lo = Math.max(0, lo - Math.max(10, lo * 0.1));
		hi = hi + Math.max(10, hi * 0.1);
	}
	const raw = (hi - lo) / 3;
	const mag = 10 ** Math.floor(Math.log10(raw));
	// never under a cent: the ticks are whole cents, and two equal ticks are a duplicate key
	const step = Math.max(
		1,
		[1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw)!
	);
	const min = Math.max(0, Math.floor(lo / step) * step);
	const max = Math.ceil(hi / step) * step;
	const ticks: number[] = [];
	for (let t = min; t <= max + step / 2; t += step) ticks.push(Math.round(t));
	return { min, max, ticks };
}
