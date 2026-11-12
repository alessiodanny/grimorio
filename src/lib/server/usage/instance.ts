/**
 * The app's usage counter (spec fase 11 §2): written every minute and when the server stops, so a
 * crash loses at most a minute of counts.
 */
import { sql } from '../db/index.ts';
import { createUsageCounter } from './counter.ts';
import { writeUsage } from './repo.ts';

export const usage = createUsageCounter((rows) => writeUsage(sql, rows));

const flush = () =>
	usage.flush().catch((err) => console.error('[usage] scrittura dei numeri fallita:', err));

const timer = setInterval(flush, 60_000);
timer.unref();
// adapter-node emits it on SIGTERM/SIGINT, after the last request
process.on('sveltekit:shutdown', () => void flush());
import.meta.hot?.dispose(() => clearInterval(timer));
