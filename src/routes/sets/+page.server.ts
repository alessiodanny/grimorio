import { db } from '#lib/server/db/index.ts';
import { listSetsByYear } from '#lib/server/pages/sets.ts';
import type { PageServerLoad } from './$types';

/** Tutte le espansioni raggruppate per anno, dalla più recente. */
export const load: PageServerLoad = async () => ({ years: await listSetsByYear(db) });
