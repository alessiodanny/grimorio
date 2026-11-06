/** The readings of a burst (spec fase 10 parte H §3): at most `limit` at once, started in arrival order. */
export function createQueue<T>(
	limit: number,
	work: (job: T) => Promise<void>
): { push(job: T): void; running(): number; waiting(): number } {
	const waiting: T[] = [];
	let running = 0;
	const next = () => {
		while (running < limit && waiting.length > 0) {
			const job = waiting.shift()!;
			running++;
			work(job)
				.catch(() => {})
				.finally(() => {
					running--;
					next();
				});
		}
	};
	return {
		push(job) {
			waiting.push(job);
			next();
		},
		running: () => running,
		waiting: () => waiting.length
	};
}
