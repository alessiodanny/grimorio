import { describe, expect, it } from 'vitest';
import { createQueue } from '../../../src/lib/scan/queue.ts';

function controlled() {
	const started: number[] = [];
	const finish = new Map<number, (fail?: boolean) => void>();
	const work = (job: number) =>
		new Promise<void>((resolve, reject) => {
			started.push(job);
			finish.set(job, (fail) => (fail ? reject(new Error('x')) : resolve()));
		});
	return { started, finish, work };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('createQueue', () => {
	it('runs at most 3 at once, in order', async () => {
		const { started, finish, work } = controlled();
		const queue = createQueue(3, work);
		for (const job of [1, 2, 3, 4, 5]) queue.push(job);
		expect(started).toEqual([1, 2, 3]);
		expect([queue.running(), queue.waiting()]).toEqual([3, 2]);
		finish.get(2)!();
		await tick();
		expect(started).toEqual([1, 2, 3, 4]);
		finish.get(1)!();
		await tick();
		expect(started).toEqual([1, 2, 3, 4, 5]);
		expect(queue.waiting()).toBe(0);
	});

	it('goes on after a failing job', async () => {
		const { started, finish, work } = controlled();
		const queue = createQueue(1, work);
		queue.push(1);
		queue.push(2);
		finish.get(1)!(true);
		await tick();
		expect(started).toEqual([1, 2]);
	});
});
