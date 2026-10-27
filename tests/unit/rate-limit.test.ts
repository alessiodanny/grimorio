import { describe, expect, it } from 'vitest';
import { createRateLimiter } from '../../src/lib/server/rate-limit.ts';

describe('createRateLimiter', () => {
	it('lets 120 requests through in a window and blocks the 121st with a retry delay', () => {
		const limiter = createRateLimiter({ limit: 120, windowMs: 60_000 });
		for (let i = 0; i < 120; i++) expect(limiter.check('1.1.1.1', 1000 + i).ok).toBe(true);
		const blocked = limiter.check('1.1.1.1', 1200);
		expect(blocked.ok).toBe(false);
		expect(blocked.retryAfterS).toBe(60); // window started at 1000, ends at 61000: ceil(59.8)
	});

	it('is ok again once the window has passed', () => {
		const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 });
		limiter.check('a', 0);
		limiter.check('a', 1);
		expect(limiter.check('a', 2).ok).toBe(false);
		expect(limiter.check('a', 60_000).ok).toBe(true);
	});

	it('counts each IP separately', () => {
		const limiter = createRateLimiter({ limit: 1, windowMs: 60_000 });
		expect(limiter.check('a', 0).ok).toBe(true);
		expect(limiter.check('a', 1).ok).toBe(false);
		expect(limiter.check('b', 1).ok).toBe(true);
	});

	it('never reports less than one second to wait when blocked', () => {
		const limiter = createRateLimiter({ limit: 1, windowMs: 60_000 });
		limiter.check('a', 0);
		const blocked = limiter.check('a', 59_999.9);
		expect(blocked.ok).toBe(false);
		expect(blocked.retryAfterS).toBe(1);
	});

	it('evicts expired windows so memory does not grow without bound', () => {
		const limiter = createRateLimiter({ limit: 1, windowMs: 1000, sweepEvery: 10 });
		for (let i = 0; i < 100; i++) limiter.check(`ip-${i}`, 0);
		expect(limiter.size()).toBe(100);
		// one window later, ten calls trigger a sweep
		for (let i = 0; i < 10; i++) limiter.check('fresh', 5000);
		expect(limiter.size()).toBe(1);
	});

	it('sweep drops only the expired windows', () => {
		const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
		limiter.check('old', 0);
		limiter.check('new', 900);
		limiter.sweep(1000);
		expect(limiter.size()).toBe(1);
		limiter.sweep(1900);
		expect(limiter.size()).toBe(0);
	});
});
